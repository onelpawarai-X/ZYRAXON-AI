// Copyright (c) 2027 onelpawarai. All rights reserved.

import { expect, test } from "@playwright/test"
import { mockZyraxonServer } from "../utils/mock-server"
import { fixture, pageMessages } from "./session-timeline.fixture"

const sessionPath = `/${Buffer.from(fixture.directory).toString("base64")}/session/${fixture.targetID}`

const shellParts = fixture.messages[fixture.targetID]!
  .flatMap((message) => message.parts)
  .filter((part) => part.tool === "bash")

// Every shell call in the fixture, not just the first one: the timeline opens on
// the most recent messages, so the part that renders is whichever is in view.
const original = shellParts.map((part) => ({ part, state: part.state }))

const running = {
  status: "running",
  input: { command: "bun typecheck" },
  metadata: { output: "checking packages/zyraxon" },
  time: { start: Date.now() },
}

function setRunning(value: boolean) {
  for (const entry of original) {
    entry.part.state = value ? (running as typeof entry.state) : entry.state
  }
}

test.beforeEach(async ({ page }) => {
  await mockZyraxonServer(page, {
    provider: fixture.provider,
    directory: fixture.directory,
    project: fixture.project,
    sessions: fixture.sessions,
    pageMessages,
    fileList: () => [],
  })
  await page.route(
    (url) => url.pathname === "/experimental/background/jobs",
    (route) => route.fulfill({ json: [] }),
  )
})

test("a running command offers the background button and it reaches the server", async ({ page }) => {
  setRunning(true)
  const promoted: string[] = []
  await page.route(
    (url) => url.pathname.startsWith("/experimental/background/jobs/") && url.pathname.endsWith("/promote"),
    (route) => {
      promoted.push(route.request().url())
      return route.fulfill({ json: true })
    },
  )

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(sessionPath)

  const button = page.locator('[data-action="tool-background"]').first()
  await expect(button).toBeVisible()
  await button.click()

  await expect.poll(() => promoted.length).toBe(1)
  expect(promoted[0]).toContain("/experimental/background/jobs/bash-")
  expect(promoted[0]).toContain("/promote")
})

test("a finished command has no background button", async ({ page }) => {
  setRunning(false)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(sessionPath)

  await expect(page.locator('[data-action="tool-background"]')).toHaveCount(0)
})
