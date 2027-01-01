// Copyright (c) 2027 onelpawarai. All rights reserved.

// The state check that stands between a finished sign-in and a connected server.
//
// A sign-in used to end with the browser on "Authorization successful" and the card on
// "sign-in was never completed", because the state written before the client registration
// was erased by the registration itself. The callback then compared against nothing and
// threw, with the authorization code already spent by the listener. The listener only
// accepts a state it registered a waiter for, so a state missing from disk is a lost
// record, not an attack — and refusing it made those installs unable to connect at all.

import { describe, expect, test } from "bun:test"
import { stateMatches } from "../src/mcp/index"

describe("oauth state check", () => {
  test("accepts the state that was issued for this handshake", () => {
    expect(stateMatches("abc123", "abc123")).toBe(true)
  })

  test("accepts a missing stored state, which is a lost record and not an attack", () => {
    expect(stateMatches(undefined, "abc123")).toBe(true)
  })

  test("refuses a different state", () => {
    expect(stateMatches("abc123", "def456")).toBe(false)
  })

  test("refuses an empty stored state that differs from the callback", () => {
    expect(stateMatches("", "abc123")).toBe(false)
  })
})
