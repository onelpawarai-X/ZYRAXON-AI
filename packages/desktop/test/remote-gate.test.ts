// Copyright (c) 2027 onelpawarai. All rights reserved.

import assert from "node:assert/strict"
import http from "node:http"
import net from "node:net"
import { test } from "node:test"
import { createRemoteGate } from "../src/main/remote-gate"

const TARGET_PASSWORD = "server-secret"

type Upstream = { url: string; seen: http.IncomingHttpHeaders[]; close: () => Promise<void> }

/** A real HTTP server standing in for the app's own server on loopback. */
async function upstream(): Promise<Upstream> {
  const seen: http.IncomingHttpHeaders[] = []
  const server = http.createServer((request, response) => {
    seen.push(request.headers)
    if (request.url === "/moved") {
      response.writeHead(302, { location: `http://127.0.0.1:${(server.address() as net.AddressInfo).port}/after` })
      response.end()
      return
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" })
    response.end(`<!doctype html><title>app</title><p>${request.url}</p>`)
  })
  // A websocket endpoint answers the upgrade itself so the test can see the relay.
  server.on("upgrade", (_request, socket) => {
    console.log("UPSTREAM upgrade seen")
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n")
    socket.write("hello-from-upstream")
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const port = (server.address() as net.AddressInfo).port
  return {
    url: `http://127.0.0.1:${port}`,
    seen,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

async function freePort() {
  const server = net.createServer()
  await new Promise<void>((resolve) => server.listen(0, "0.0.0.0", resolve))
  const port = (server.address() as net.AddressInfo).port
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return port
}

async function setup(options?: { credentials?: { username: string; password: string } }) {
  const app = await upstream()
  const port = await freePort()
  const gate = createRemoteGate({
    targetUrl: app.url,
    targetPassword: TARGET_PASSWORD,
    port,
    credentials: options?.credentials ?? { username: "zyraxon", password: "opensesame" },
  })
  await gate.start()
  assert.equal(gate.state().listening, true)
  return {
    app,
    gate,
    port,
    base: `http://127.0.0.1:${port}`,
    close: async () => {
      await gate.stop()
      await app.close()
    },
  }
}

function token(username: string, password: string) {
  return Buffer.from(`${username}:${password}`).toString("base64")
}

test("a request with no credentials is refused with a sign-in challenge", async () => {
  const context = await setup()
  try {
    const answer = await fetch(`${context.base}/`)
    assert.equal(answer.status, 401)
    assert.match(answer.headers.get("www-authenticate") ?? "", /Basic realm="ZYRAXON"/)
    assert.equal(context.app.seen.length, 0, "nothing reaches the app without signing in")
  } finally {
    await context.close()
  }
})

test("a wrong password is refused", async () => {
  const context = await setup()
  try {
    const answer = await fetch(`${context.base}/?auth_token=${encodeURIComponent(token("zyraxon", "wrong"))}`)
    assert.equal(answer.status, 401)
  } finally {
    await context.close()
  }
})

test("a link signs the browser in once and leaves a plain address behind", async () => {
  const context = await setup()
  try {
    const answer = await fetch(`${context.base}/?auth_token=${encodeURIComponent(token("zyraxon", "opensesame"))}`, {
      redirect: "manual",
    })
    assert.equal(answer.status, 302)
    assert.equal(answer.headers.get("location"), "/", "the token is removed from the address bar")
    const cookie = answer.headers.get("set-cookie") ?? ""
    assert.match(cookie, /zy_remote=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Lax/)

    const page = await fetch(`${context.base}/`, { headers: { cookie: cookie.split(";")[0] } })
    assert.equal(page.status, 200)
    assert.match(await page.text(), /<!doctype html>/)
    assert.equal(
      context.app.seen.at(-1)?.authorization,
      `Basic ${Buffer.from(`zyraxon:${TARGET_PASSWORD}`).toString("base64")}`,
      "the app is reached with its own password, never the visitor's",
    )
  } finally {
    await context.close()
  }
})

test("a link on a deeper path keeps the path after signing in", async () => {
  const context = await setup()
  try {
    const answer = await fetch(`${context.base}/session/abc?auth_token=${encodeURIComponent(token("zyraxon", "opensesame"))}`, {
      redirect: "manual",
    })
    assert.equal(answer.status, 302)
    assert.equal(answer.headers.get("location"), "/session/abc")
  } finally {
    await context.close()
  }
})

test("Basic auth works without a link, the way a browser's own dialog sends it", async () => {
  const context = await setup()
  try {
    const answer = await fetch(`${context.base}/`, {
      headers: { authorization: `Basic ${token("zyraxon", "opensesame")}` },
    })
    assert.equal(answer.status, 200)
    assert.match(await answer.text(), /<p>\/<\/p>/)
  } finally {
    await context.close()
  }
})

test("a redirect to the app's own loopback address is rewritten to the address the browser used", async () => {
  const context = await setup()
  try {
    const answer = await fetch(`${context.base}/moved`, {
      redirect: "manual",
      headers: { authorization: `Basic ${token("zyraxon", "opensesame")}` },
    })
    assert.equal(answer.status, 302)
    assert.equal(answer.headers.get("location"), `//127.0.0.1:${context.port}/after`)
  } finally {
    await context.close()
  }
})

test("the browser's own address is passed on so the app builds links the visitor can open", async () => {
  const context = await setup()
  try {
    await new Promise<void>((resolve, reject) => {
      http
        .get(
          {
            host: "127.0.0.1",
            port: context.port,
            path: "/",
            headers: {
              authorization: `Basic ${token("zyraxon", "opensesame")}`,
              host: "zyraxon.trycloudflare.com",
            },
          },
          (answer) => {
            answer.resume()
            answer.on("end", resolve)
          },
        )
        .on("error", reject)
    })
    const headers = context.app.seen.at(-1) ?? {}
    assert.equal(headers["x-forwarded-proto"], "https")
    assert.equal(headers["x-forwarded-host"], "zyraxon.trycloudflare.com")
  } finally {
    await context.close()
  }
})

test("a new password takes effect on the next request, with no restart", async () => {
  const context = await setup()
  try {
    const first = await fetch(`${context.base}/?auth_token=${encodeURIComponent(token("zyraxon", "opensesame"))}`, {
      redirect: "manual",
    })
    const cookie = (first.headers.get("set-cookie") ?? "").split(";")[0]

    context.gate.update({ credentials: { username: "zyraxon", password: "second-password" } })

    assert.equal((await fetch(`${context.base}/`, { headers: { cookie } })).status, 401, "the old cookie is dead")
    assert.equal(
      (await fetch(`${context.base}/?auth_token=${encodeURIComponent(token("zyraxon", "opensesame"))}`, { redirect: "manual" })).status,
      401,
      "the old link is dead",
    )
    assert.equal(
      (await fetch(`${context.base}/?auth_token=${encodeURIComponent(token("zyraxon", "second-password"))}`, { redirect: "manual" }))
        .status,
      302,
      "the new password works without restarting anything",
    )
    assert.equal(context.gate.state().listening, true)
  } finally {
    await context.close()
  }
})

test("a new port is served after stop and start, and the old one is free", async () => {
  const context = await setup()
  try {
    const next = await freePort()
    context.gate.update({ port: next })
    await context.gate.stop()
    await context.gate.start()
    assert.equal(context.gate.state().listening, true)
    const answer = await fetch(`http://127.0.0.1:${next}/`, {
      headers: { authorization: `Basic ${token("zyraxon", "opensesame")}` },
    })
    assert.equal(answer.status, 200)
    await assert.rejects(fetch(`${context.base}/`), "the old port no longer answers")
  } finally {
    await context.close()
  }
})
