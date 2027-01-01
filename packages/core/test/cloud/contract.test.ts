// Copyright (c) 2027 onelpawarai. All rights reserved.

import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { CloudContract } from "../../src/cloud/contract"
import { SURFACES_TEXT } from "../../src/cloud/surfaces"
import { BLOCKS_TEXT } from "../../src/cloud/blocks"

test("the three-surface section is the shared text", () => {
  expect(createHash("sha256").update(SURFACES_TEXT).digest("hex")).toBe(
    "fc46f7e120cf69f8e27f0bb6676143f13b95132c1a0fe2c5177e80b5ffabe2f4",
  )
})

test("the chat-blocks guide is the shared text", () => {
  expect(createHash("sha256").update(BLOCKS_TEXT).digest("hex")).toBe("2a4d33f69bc15c9e59daf7c69a98f7d94b01fcccd47046ea431e8247072af8b4")
})

test("the desktop suffix, the page suffix and the turn line carry the surfaces", () => {
  const full = CloudContract.contractText({ baseline: "x", delegateTool: "cloud_subagent", cloudOrigin: "https://c" })
  const page = CloudContract.pageSuffix({ cloudOrigin: "https://c" })
  expect(full).toContain(SURFACES_TEXT.trim())
  expect(full).toContain(BLOCKS_TEXT.trim())
  expect(page).toContain(BLOCKS_TEXT.trim())
  expect(page).toContain(SURFACES_TEXT.trim())
  const line = CloudContract.turnContextPrefix({ now: 0 })
  expect(line).toContain("surface desktop")
  expect(CloudContract.stripTurnContext(line + "hi")).toBe("hi")
})

test("a stripped turn hides the mode contract block too", () => {
  const sent =
    "<<<ZYRAXON-MODE-CONTRACT build>>>\nrules\n<<<END-ZYRAXON-MODE-CONTRACT>>>\n" +
    CloudContract.turnContextPrefix({ now: 0 }) +
    "hello"
  expect(CloudContract.stripTurnContext(sent)).toBe("hello")
})
