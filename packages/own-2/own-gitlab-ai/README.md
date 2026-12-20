# @zyraxon-ai/own-gitlab-ai

Replaces `gitlab-ai-provider`. GitLab Duo chat provider with SSE streaming, instance-aware auth
and Duo Workflow (agent mode) endpoints.

## Features

- `createGitLab()` — `LanguageModelV3` chat model posting to `/api/v4/ai/duo_chat/completions`.
- Instance-aware headers: bearer token, `X-Gitlab-Instance-Id`, `X-Gitlab-Global-User-Id`, feature enablement namespace ids.
- Streaming SSE parser (`parseDuoStream`) with error event handling; non-stream aggregation for `doGenerate`.
- Prompt flattening (`toDuoPrompt`) for system/user/assistant/tool messages.
- Workflow agent mode: `createWorkflow`, `listWorkflows`, `sendWorkflowEvent`.

## Usage

```ts
import { createGitLab } from "@zyraxon-ai/own-gitlab-ai"
import { streamText } from "@zyraxon-ai/own-ai"

const gitlab = createGitLab({
  instanceUrl: "https://gitlab.example.com",
  token: process.env.GITLAB_TOKEN,
  instanceId: process.env.GITLAB_INSTANCE_ID,
  globalUserId: process.env.GITLAB_USER_ID,
})

const result = streamText({ model: gitlab.chat("duo-chat"), prompt: "Why did pipeline #42 fail?" })

const workflow = await gitlab.createWorkflow({ goal: "Fix the failing pipeline", projectId: 42 })
```

## API

| Export | Purpose |
|---|---|
| `createGitLab`, `GitLabProvider`, `GitLabLanguageModel` | Provider |
| `toDuoPrompt`, `parseDuoStream` | Prompt/stream helpers |
| `GitLabError`, `GitLabSettings`, `GitLabWorkflow` | Errors/types |
| `GITLAB_CLOUD_URL` | Default instance |

## Testing

```bash
bun test                                                    # Bun
node --import ../../../scripts/node-test/loader.mjs \
  --experimental-transform-types --test --test-force-exit "test/**/*.test.ts"   # Node
```

Uses a local server to verify headers, prompt mapping, SSE aggregation, error events and workflow calls.
