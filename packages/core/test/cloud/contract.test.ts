import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { CloudContract } from "../../src/cloud/contract"
import { SURFACES_TEXT } from "../../src/cloud/surfaces"

test("the three-surface section is the shared text", () => {
  expect(createHash("sha256").update(SURFACES_TEXT).digest("hex")).toBe(
    "89bc51b31cecfe0e01d143648b83963c054e7da136dd864c4aed6801e7b51d70",
  )
})

test("the desktop suffix, the page suffix and the turn line carry the surfaces", () => {
  const full = CloudContract.contractText({ baseline: "x", delegateTool: "cloud_subagent", cloudOrigin: "https://c" })
  const page = CloudContract.pageSuffix({ cloudOrigin: "https://c" })
  expect(full).toContain(SURFACES_TEXT.trim())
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
