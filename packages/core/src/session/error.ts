// ZYRAXON session error definitions
// Copyright (c) 2026 onelpawarai. All rights reserved.

import { Schema } from "effect"
import { SessionMessage } from "./message"
import { SessionSchema } from "./schema"

export class MessageDecodeError extends Schema.TaggedError<MessageDecodeError>()("Session.MessageDecodeError", {
  sessionID: SessionSchema.ID,
  messageID: SessionMessage.ID,
}) {
  override get message() {
    return `Failed to decode message ${this.messageID} in session ${this.sessionID}`
  }
}

export class ContextSnapshotDecodeError extends Schema.TaggedError<ContextSnapshotDecodeError>()(
  "Session.ContextSnapshotDecodeError",
  {
    sessionID: SessionSchema.ID,
    details: Schema.String,
  },
) {
  override get message() {
    return `Failed to decode context snapshot for session ${this.sessionID}: ${this.details}`
  }
}

export class SessionNotFoundError extends Schema.TaggedError<SessionNotFoundError>()("Session.NotFoundError", {
  sessionID: SessionSchema.ID,
}) {
  override get message() {
    return `Session not found: ${this.sessionID}`
  }
}

export class InvalidCursorError extends Schema.TaggedError<InvalidCursorError>()("Session.InvalidCursorError", {}) {
  override get message() {
    return "Invalid cursor"
  }
}

export class MessageNotFoundError extends Schema.TaggedError<MessageNotFoundError>()("Session.MessageNotFoundError", {
  sessionID: SessionSchema.ID,
  messageID: SessionMessage.ID,
}) {
  override get message() {
    return `Message not found: ${this.messageID} in session ${this.sessionID}`
  }
}

export class BusyError extends Schema.TaggedError<BusyError>()("Session.BusyError", {
  sessionID: SessionSchema.ID,
}) {
  override get message() {
    return `Session is busy: ${this.sessionID}`
  }
}