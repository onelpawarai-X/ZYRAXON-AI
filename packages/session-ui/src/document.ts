import type { FileDiffInfo, SessionMessageInfo, SessionStatus } from "@zyraxon-ai/client/promise"

export type SessionDocument = {
  sessionID: string
  messages: SessionMessageInfo[]
  status: SessionStatus
  diffs: FileDiffInfo[]
}
