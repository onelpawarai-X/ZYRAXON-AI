// Copyright (c) 2026 onelpawarai. All rights reserved.

export * as CloudEvents from "./events"

/**
 * The kinds a cloud conversation's log is made of.
 *
 * The agent server emits a flat stream of events. Three details are easy to get
 * wrong and are handled here: a delta's `content` may be a string or a list of
 * typed parts, reasoning arrives both on deltas (`reasoning_content`) and on
 * actions, and an unknown kind must survive as `other` rather than vanish.
 */
export type CloudEvent = CloudEventBody & {
  /** The log's own timestamp for this event; empty for a frame that carries none. */
  readonly at: string
}
type CloudEventBody =
  | { kind: "delta"; id: string; text: string; reasoning: string }
  | {
      kind: "action"
      id: string
      name: string
      args: Record<string, unknown>
      callId: string
      thinking: string
      say: string
    }
  | { kind: "observation"; id: string; name: string; text: string }
  | { kind: "message"; id: string; role: string; text: string; reasoning: string }
  | { kind: "status"; id: string; value: string }
  | { kind: "error"; id: string; code: string; detail: string }
  | { kind: "other"; id: string; raw: string }

function str(o: Record<string, unknown>, key: string, fallback = "") {
  const value = o[key]
  if (value === null || value === undefined) return fallback
  const text = String(value)
  return text === "null" ? fallback : text
}

/** The text of a `content` field, whether it is a string or typed parts. */
export function contentText(value: unknown): string {
  if (typeof value === "string") return value
  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === "string") return part
        if (part && typeof part === "object") {
          const o = part as Record<string, unknown>
          if (o.type === "text" || o.type === undefined) return String(o.text ?? "")
        }
        return ""
      })
      .join("")
  }
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>
    return contentText(o.text ?? o.content)
  }
  return ""
}

/** Tool-call arguments, whether they arrive as an object or a JSON string. */
function parseArgs(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value) as unknown
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch {
      /* not JSON — treated as no arguments */
    }
  }
  return {}
}

/** A tool result's readable text, from whichever field carries it. */
function observationText(value: unknown): string {
  if (typeof value === "string") return value
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const o = value as Record<string, unknown>
    const direct = contentText(o.content)
    if (direct) return direct
    for (const key of ["text", "output", "stdout", "error", "message", "detail"]) {
      const text = str(o, key)
      if (text) return text
    }
    return JSON.stringify(o)
  }
  return contentText(value)
}

/** Parse an already-decoded event object. */
export function eventFrom(o: Record<string, unknown>, raw = ""): CloudEvent {
  return { ...bodyFrom(o, raw), at: str(o, "timestamp") }
}

function bodyFrom(o: Record<string, unknown>, raw: string): CloudEventBody {
  const id = str(o, "id")
  switch (str(o, "kind")) {
    case "StreamingDeltaEvent":
      return {
        kind: "delta",
        id,
        text: contentText(o.content),
        reasoning: str(o, "reasoning_content") || str(o, "reasoning"),
      }
    case "ActionEvent": {
      const call = (o.tool_call as Record<string, unknown>) ?? {}
      return {
        kind: "action",
        id,
        name: str(o, "tool_name") || str(call, "name"),
        args: parseArgs(call.arguments),
        callId: str(call, "id"),
        thinking: str(o, "reasoning_content") || str(o, "reasoning"),
        say: contentText(o.thought),
      }
    }
    case "ObservationEvent":
      return { kind: "observation", id, name: str(o, "tool_name"), text: observationText(o.observation) }
    case "MessageEvent": {
      const message = (o.llm_message as Record<string, unknown>) ?? {}
      return {
        kind: "message",
        id,
        role: str(message, "role"),
        text: contentText(message.content),
        reasoning: str(message, "reasoning_content") || str(message, "reasoning"),
      }
    }
    case "ConversationStateUpdateEvent":
      if (str(o, "key") === "execution_status") return { kind: "status", id, value: str(o, "value") }
      return { kind: "other", id, raw: raw || JSON.stringify(o) }
    case "ConversationErrorEvent":
      return { kind: "error", id, code: str(o, "code"), detail: str(o, "detail") }
    default:
      return { kind: "other", id, raw: raw || JSON.stringify(o) }
  }
}

/** Parse one raw frame (a JSON string) into a CloudEvent, or null if unreadable. */
export function parseCloudEvent(raw: string): CloudEvent | null {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== "object") return null
    return eventFrom(parsed as Record<string, unknown>, raw)
  } catch {
    return null
  }
}

/** True when a status value means the agent has stopped working. */
export function isSettledStatus(value: string) {
  return /^(idle|finished|stopped|error|paused|awaiting_user_input)$/i.test(value.trim())
}
