// Copyright (c) 2026 onelpawarai. All rights reserved.

import { expect, test } from "@playwright/test"
import { mockZyraxonServer } from "../utils/mock-server"
import { fixture, pageMessages } from "./session-timeline.fixture"

const now = Date.now()

const jobs = [
  {
    id: "bash-call_1",
    type: "bash",
    title: "pnpm install --frozen-lockfile",
    status: "running",
    started_at: now - 95_000,
    output: "Progress: resolved 621, reused 590, downloaded 12",
    metadata: { sessionId: fixture.targetID, command: "pnpm install --frozen-lockfile" },
  },
  {
    id: "bash-call_2",
    type: "bash",
    title: "bun test packages/app",
    status: "error",
    started_at: now - 240_000,
    completed_at: now - 61_000,
    output: "178 pass\n2 fail",
    error: "2 tests failed",
    metadata: { sessionId: fixture.targetID, command: "bun test packages/app/src/components" },
  },
  {
    id: "ses_child_1",
    type: "task",
    title: "Scan the font pipeline for duplicated shaping code",
    status: "running",
    started_at: now - 184_000,
    metadata: { parentSessionId: fixture.targetID, sessionId: "ses_child_1", agentName: "explore" },
  },
]

const sessionPath = `/${Buffer.from(fixture.directory).toString("base64")}/session/${fixture.targetID}`

function mockJobs(list: unknown[]) {
  return (page: import("@playwright/test").Page) =>
    page.route(
      (url) => url.pathname === "/experimental/background/jobs",
      (route) => route.fulfill({ json: list }),
    )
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
  await mockJobs(jobs)(page)
})

test("the background panel lists what is running and shows a job's output", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(sessionPath)

  await page.getByRole("button", { name: "Background" }).click()
  // It opens on the first tab that has work in it, which here is the subagent.
  await expect(page.getByRole("button", { name: "Subagents 1" })).toBeVisible()
  await expect(page.getByRole("button", { name: /^explore/ })).toBeVisible()

  await page.getByRole("button", { name: "Shell 2" }).click()
  await expect(page.getByRole("button", { name: /^pnpm install/ })).toBeVisible()
  await expect(page.getByRole("button", { name: /^bun test packages/ })).toBeVisible()

  await page.getByRole("button", { name: /^bun test packages/ }).click()
  const output = page.getByRole("dialog").locator("pre")
  await expect(output).toContainText("178 pass")
  await expect(output).toContainText("2 tests failed")
})

test("the keyboard drives the panel and stopping a running job reaches the server", async ({ page }) => {
  const stops: string[] = []
  await page.route(
    (url) => url.pathname.startsWith("/experimental/background/jobs/") && url.pathname.endsWith("/stop"),
    (route) => {
      stops.push(route.request().url())
      return route.fulfill({ json: jobs[0] })
    },
  )

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(sessionPath)

  await page.getByRole("button", { name: "Background" }).click()
  await expect(page.getByRole("button", { name: /^explore/ })).toBeVisible()

  await page.keyboard.press("ArrowRight")
  await expect(page.getByRole("button", { name: /^pnpm install/ })).toBeVisible()

  await page.keyboard.press("Enter")
  await expect(page.getByRole("button", { name: "Copy", exact: true })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("button", { name: "Copy", exact: true })).toBeHidden()

  await page.keyboard.press("x")
  await expect.poll(() => stops.length).toBe(1)
  expect(stops[0]).toContain("/experimental/background/jobs/bash-call_1/stop")

  await page.keyboard.press("Escape")
  await expect(page.getByRole("button", { name: "Background" })).toBeVisible()
})

test("nothing in the background means no panel at all", async ({ page }) => {
  await mockJobs([])(page)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(sessionPath)
  await expect(page.locator("#root")).toBeAttached()
  await expect(page.getByRole("button", { name: "Background" })).toBeHidden()
})
