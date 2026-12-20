import { describe, expect, test } from "bun:test"
import { GitLabError, createGitLab, parseDuoStream, toDuoPrompt } from "@zyraxon-ai/own-gitlab-ai"
import type { LanguageModelStreamPart } from "@zyraxon-ai/own-ai"

function sse(lines: string[]): Response {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const line of lines) controller.enqueue(new TextEncoder().encode(`${line}\n`))
        controller.close()
      },
    }),
    { headers: { "content-type": "text/event-stream" } },
  )
}

function mockServer(handler: (request: Request, body: any) => Response | Promise<Response>) {
  const requests: Array<{ url: string; body: any; headers: Headers }> = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const body = await request.json().catch(() => undefined)
      requests.push({ url: request.url, body, headers: request.headers })
      return handler(request, body)
    },
  })
  return { server, requests, baseURL: `http://localhost:${server.port}` }
}

async function collect(stream: ReadableStream<LanguageModelStreamPart>) {
  const parts: LanguageModelStreamPart[] = []
  const reader = stream.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
  }
  return parts
}

describe("prompt mapping", () => {
  test("flattens messages into a Duo prompt", () => {
    const { content, system } = toDuoPrompt([
      { role: "system", content: "You are GitLab Duo." },
      { role: "user", content: "Explain this pipeline" },
      { role: "assistant", content: [{ type: "text", text: "Sure" }] },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "1", toolName: "read", output: { ok: true } }] },
      { role: "user", content: [{ type: "text", text: "more" }, { type: "image", image: "data:image/png;base64,AA" }] },
    ])
    expect(system).toBe("You are GitLab Duo.")
    expect(content).toBe(
      [
        "Explain this pipeline",
        "Assistant: Sure",
        'Tool read: {"ok":true}',
        "more\n[image]",
      ].join("\n\n"),
    )
  })
})

describe("stream parsing", () => {
  test("yields content deltas and ignores noise", async () => {
    const stream = sse([
      "event: message",
      'data: {"content":"Hello"}',
      "",
      ": keep-alive",
      'data: {"content":" world"}',
      "data: [DONE]",
    ]).body!
    const deltas: string[] = []
    for await (const delta of parseDuoStream(stream)) deltas.push(delta)
    expect(deltas).toEqual(["Hello", " world"])
  })

  test("raises GitLab errors for error events", async () => {
    const stream = sse(['data: {"errors":[{"message":"quota exceeded"}]}']).body!
    await expect(
      (async () => {
        for await (const _delta of parseDuoStream(stream)) {
          // drain
        }
      })(),
    ).rejects.toThrow("quota exceeded")
  })
})

describe("language model", () => {
  test("streams chat completions with instance headers", async () => {
    const { server, requests, baseURL } = mockServer(() =>
      sse(['data: {"content":"Hi"}', 'data: {"content":" there"}', "data: [DONE]"]),
    )
    const provider = createGitLab({
      instanceUrl: baseURL,
      token: "glpat-123",
      instanceId: "inst-1",
      globalUserId: "user-9",
      featureEnablementNamespaceIds: ["1", "2"],
    })
    try {
      const { stream } = await provider.chat("duo-chat").doStream({
        prompt: [
          { role: "system", content: "be brief" },
          { role: "user", content: "hello" },
        ],
        temperature: 0.3,
        maxOutputTokens: 128,
      })
      const parts = await collect(stream)
      expect(parts.filter((part) => part.type === "text-delta").map((part) => (part as { delta: string }).delta).join("")).toBe("Hi there")
      expect(parts.at(-1)).toMatchObject({ type: "finish", finishReason: "stop" })

      const request = requests[0]!
      expect(request.url).toBe(`${baseURL}/api/v4/ai/duo_chat/completions`)
      expect(request.headers.get("authorization")).toBe("Bearer glpat-123")
      expect(request.headers.get("x-gitlab-instance-id")).toBe("inst-1")
      expect(request.headers.get("x-gitlab-global-user-id")).toBe("user-9")
      expect(request.headers.get("x-gitlab-feature-enabled-by-namespace-ids")).toBe("1,2")
      expect(request.body).toMatchObject({
        content: "hello",
        additional_context: [{ category: "system", content: "be brief" }],
        model: "duo-chat",
        stream: true,
        temperature: 0.3,
        max_tokens: 128,
      })
    } finally {
      server.stop(true)
    }
  })

  test("aggregates generate responses", async () => {
    const { server, baseURL } = mockServer(() => sse(['data: {"content":"sum"}', 'data: {"content":"mary"}']))
    const provider = createGitLab({ instanceUrl: baseURL, token: "t" })
    try {
      const result = await provider.languageModel("duo-chat").doGenerate({ prompt: [{ role: "user", content: "hi" }] })
      expect(result.content).toEqual([{ type: "text", text: "summary" }])
      expect(result.finishReason).toBe("stop")
    } finally {
      server.stop(true)
    }
  })

  test("maps HTTP errors", async () => {
    const { server, baseURL } = mockServer(() => Response.json({ message: "401 Unauthorized" }, { status: 401 }))
    const provider = createGitLab({ instanceUrl: baseURL, token: "bad" })
    try {
      const error = await provider.chat().doGenerate({ prompt: [{ role: "user", content: "hi" }] }).catch((caught) => caught)
      expect(error).toBeInstanceOf(GitLabError)
      expect(error).toMatchObject({ status: 401, message: "401 Unauthorized" })
    } finally {
      server.stop(true)
    }
  })

  test("surfaces mid-stream errors as error parts", async () => {
    const { server, baseURL } = mockServer(() => sse(['data: {"errors":["boom"]}']))
    const provider = createGitLab({ instanceUrl: baseURL, token: "t" })
    try {
      const { stream } = await provider.chat().doStream({ prompt: [{ role: "user", content: "hi" }] })
      const parts = await collect(stream)
      expect(parts.some((part) => part.type === "error")).toBe(true)
    } finally {
      server.stop(true)
    }
  })
})

describe("workflow agent mode", () => {
  test("creates, lists and advances workflows", async () => {
    const { server, requests, baseURL } = mockServer((request) => {
      const url = new URL(request.url)
      if (request.method === "POST" && url.pathname.endsWith("/events")) return Response.json({ id: 7, status: "running" })
      if (request.method === "POST") return Response.json({ id: 7, goal: "fix pipeline", status: "created" })
      return Response.json([{ id: 7, goal: "fix pipeline", status: "running" }])
    })
    const provider = createGitLab({ instanceUrl: baseURL, token: "t" })
    try {
      const created = await provider.createWorkflow({ goal: "fix pipeline", projectId: 42 })
      expect(created).toEqual({ id: 7, goal: "fix pipeline", status: "created" })
      expect(requests[0]!.body).toMatchObject({ goal: "fix pipeline", project_id: 42 })

      expect(await provider.listWorkflows()).toHaveLength(1)

      const advanced = await provider.sendWorkflowEvent(7, { event: "resume" })
      expect(advanced.status).toBe("running")
      expect(requests[2]!.url).toBe(`${baseURL}/api/v4/ai/duo_workflows/workflows/7/events`)
    } finally {
      server.stop(true)
    }
  })
})
