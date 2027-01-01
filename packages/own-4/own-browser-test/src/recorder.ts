// Copyright (c) 2027 onelpawarai. All rights reserved.

import type { Page } from "@zyraxon-ai/own-browser"

export type RecordedAction =
  | { type: "goto"; url: string }
  | { type: "click"; selector: string }
  | { type: "fill"; selector: string; value: string }
  | { type: "type"; selector: string; text: string }
  | { type: "press"; key: string }
  | { type: "select"; selector: string; values: string[] }
  | { type: "waitForSelector"; selector: string }

export interface Recording {
  version: 1
  createdAt: string
  startUrl?: string
  actions: RecordedAction[]
}

/** Records user-level actions so scenarios can be replayed deterministically. */
export class Recorder {
  readonly actions: RecordedAction[] = []
  #page: Page
  #startUrl?: string

  constructor(page: Page) {
    this.#page = page
  }

  async goto(url: string): Promise<void> {
    this.#startUrl ??= url
    await this.#page.goto(url)
    this.actions.push({ type: "goto", url })
  }

  async click(selector: string): Promise<void> {
    await this.#page.click(selector)
    this.actions.push({ type: "click", selector })
  }

  async fill(selector: string, value: string): Promise<void> {
    await this.#page.fill(selector, value)
    this.actions.push({ type: "fill", selector, value })
  }

  async type(selector: string, text: string): Promise<void> {
    await this.#page.type(selector, text)
    this.actions.push({ type: "type", selector, text })
  }

  async press(key: string): Promise<void> {
    await this.#page.press(key)
    this.actions.push({ type: "press", key })
  }

  async selectOption(selector: string, values: string[]): Promise<void> {
    await this.#page.selectOption(selector, values)
    this.actions.push({ type: "select", selector, values })
  }

  async waitForSelector(selector: string): Promise<void> {
    await this.#page.waitForSelector(selector, { state: "visible" })
    this.actions.push({ type: "waitForSelector", selector })
  }

  toRecording(): Recording {
    return { version: 1, createdAt: new Date().toISOString(), startUrl: this.#startUrl, actions: [...this.actions] }
  }

  toJSON(): string {
    return JSON.stringify(this.toRecording(), null, 2)
  }

  /** Replays the recorded actions against a page (defaults to the recording page). */
  async replay(target: Page = this.#page): Promise<void> {
    for (const action of this.actions) {
      switch (action.type) {
        case "goto":
          await target.goto(action.url)
          break
        case "click":
          await target.click(action.selector)
          break
        case "fill":
          await target.fill(action.selector, action.value)
          break
        case "type":
          await target.type(action.selector, action.text)
          break
        case "press":
          await target.press(action.key)
          break
        case "select":
          await target.selectOption(action.selector, action.values)
          break
        case "waitForSelector":
          await target.waitForSelector(action.selector, { state: "visible" })
          break
      }
    }
  }

  static fromJSON(page: Page, json: string): Recorder {
    const recording = JSON.parse(json) as Recording
    if (recording.version !== 1) throw new Error(`unsupported recording version ${String(recording.version)}`)
    const recorder = new Recorder(page)
    recorder.actions.push(...recording.actions)
    return recorder
  }
}
