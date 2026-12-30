// Copyright (c) 2026 onelpawarai. All rights reserved.

import { BrowserError } from "@zyraxon-ai/own-browser"
import type { BrowserController, TargetSpec } from "./controller"
import { image, text, type CallToolResult, type ToolDefinition } from "./protocol"
import type { JsonSchema } from "./schema"

const targetProperties: Record<string, JsonSchema> = {
  ref: { type: "string", description: "Element ref from the latest browser_snapshot (preferred, stable across layout changes)." },
  selector: { type: "string", description: "Resilient selector: css, role=button[name=Save], text=Save, testid=save, label=Email, placeholder=..." },
  element: { type: "string", description: "Human-readable element description (visible text)." },
}

const targetSchema: JsonSchema = { type: "object", properties: targetProperties, additionalProperties: false }

function targetOf(args: Record<string, unknown>): TargetSpec {
  return {
    ref: typeof args.ref === "string" ? args.ref : undefined,
    selector: typeof args.selector === "string" ? args.selector : undefined,
    element: typeof args.element === "string" ? args.element : undefined,
  }
}

function requireTarget(args: Record<string, unknown>): TargetSpec {
  const target = targetOf(args)
  if (!target.ref && !target.selector && !target.element) throw new BrowserError("one of ref, selector or element is required", { code: "action", retryable: false })
  return target
}

function json(value: unknown): CallToolResult {
  return { content: [text(JSON.stringify(value, null, 2))], structuredContent: value }
}

function ok(message: string): CallToolResult {
  return { content: [text(message)] }
}

/** All browser tools exposed over MCP. */
export function browserTools(controller: BrowserController): ToolDefinition[] {
  return [
    {
      name: "browser_navigate",
      title: "Navigate",
      description: "Navigate the current tab to a URL and return the page title, status and a compact accessibility snapshot.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: {
          url: { type: "string", description: "Absolute URL to open." },
          waitUntil: { type: "string", enum: ["load", "domcontentloaded", "networkidle"], default: "load" },
        },
        required: ["url"],
        additionalProperties: false,
      },
      async handler(args) {
        const result = await controller.navigate(String(args.url), { waitUntil: (args.waitUntil as "load" | undefined) ?? "load" })
        const snapshot = await controller.snapshot({ maxNodes: 250 })
        return {
          content: [
            text(`Navigated to ${result.url} (HTTP ${result.status})\nTitle: ${result.title}\n\n${snapshot.text.slice(0, 8_000)}`),
          ],
          structuredContent: { ...result, nodes: snapshot.nodes },
        }
      },
    },
    {
      name: "browser_navigate_back",
      title: "Go back",
      description: "Navigate back in the current tab's history.",
      mutating: true,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      async handler() {
        const result = await controller.goBack()
        return json(result)
      },
    },
    {
      name: "browser_navigate_forward",
      title: "Go forward",
      description: "Navigate forward in the current tab's history.",
      mutating: true,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      async handler() {
        const result = await controller.goForward()
        return json(result)
      },
    },
    {
      name: "browser_reload",
      title: "Reload",
      description: "Reload the current page and wait for load.",
      mutating: true,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      async handler() {
        const page = await controller.page()
        await page.reload()
        return json({ url: await page.url(), title: await page.title() })
      },
    },
    {
      name: "browser_snapshot",
      title: "Accessibility snapshot",
      description: "Capture the accessibility tree of the page. Returns a compact YAML-like tree with [ref=eN] handles to pass to click/type tools.",
      inputSchema: {
        type: "object",
        properties: { maxNodes: { type: "integer", minimum: 10, maximum: 5000, default: 1200 } },
        additionalProperties: false,
      },
      async handler(args) {
        const snapshot = await controller.snapshot({ maxNodes: typeof args.maxNodes === "number" ? args.maxNodes : undefined })
        return {
          content: [text(`# ${snapshot.title} — ${snapshot.url}\n${snapshot.text}`)],
          structuredContent: { url: snapshot.url, title: snapshot.title, nodes: snapshot.nodes, refs: Object.keys(snapshot.refs) },
        }
      },
    },
    {
      name: "browser_click",
      title: "Click",
      description: "Click an element identified by ref, resilient selector or visible text. Uses real mouse events with actionability checks and retries.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: {
          ...targetProperties,
          button: { type: "string", enum: ["left", "right", "middle"], default: "left" },
          doubleClick: { type: "boolean", default: false },
          modifiers: { type: "array", items: { type: "string", enum: ["Alt", "Control", "ControlOrMeta", "Meta", "Shift"] }, maxItems: 4 },
        },
        additionalProperties: false,
      },
      async handler(args) {
        await controller.click(requireTarget(args), {
          button: args.button as "left" | undefined,
          doubleClick: args.doubleClick === true,
          modifiers: args.modifiers as Array<"Alt"> | undefined,
        })
        return ok("clicked")
      },
    },
    {
      name: "browser_type",
      title: "Type",
      description: "Focus an input, replace its value with text and optionally submit with Enter.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: {
          ...targetProperties,
          text: { type: "string" },
          slowly: { type: "boolean", default: false },
          submit: { type: "boolean", default: false },
        },
        required: ["text"],
        additionalProperties: false,
      },
      async handler(args) {
        await controller.type(requireTarget(args), String(args.text), { slowly: args.slowly === true, submit: args.submit === true })
        return ok("typed")
      },
    },
    {
      name: "browser_fill_form",
      title: "Fill form",
      description: "Fill multiple form fields in one call. Each field resolves by ref/selector and is filled according to its type.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: {
          fields: {
            type: "array",
            maxItems: 40,
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                ref: { type: "string" },
                selector: { type: "string" },
                element: { type: "string" },
                type: { type: "string", enum: ["text", "checkbox", "radio", "combobox", "listbox", "slider"] },
                value: { type: "string" },
              },
              additionalProperties: false,
            },
          },
        },
        required: ["fields"],
        additionalProperties: false,
      },
      async handler(args) {
        const fields = (args.fields as Array<Record<string, unknown>>) ?? []
        const results = await controller.fillForm(fields as never)
        return json({ filled: results })
      },
    },
    {
      name: "browser_press_key",
      title: "Press key",
      description: "Press a key or chord on the focused element (Enter, Tab, ArrowDown, Control+A, ...).",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: { key: { type: "string" } },
        required: ["key"],
        additionalProperties: false,
      },
      async handler(args) {
        await controller.press(String(args.key))
        return ok(`pressed ${String(args.key)}`)
      },
    },
    {
      name: "browser_hover",
      title: "Hover",
      description: "Move the mouse over an element to reveal menus, tooltips or hover styles.",
      inputSchema: { ...targetSchema, required: [] },
      async handler(args) {
        await controller.hover(requireTarget(args))
        return ok("hovered")
      },
    },
    {
      name: "browser_select_option",
      title: "Select option",
      description: "Select one or more options in a <select> by value or label.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: { ...targetProperties, values: { type: "array", items: { type: "string" }, maxItems: 50 } },
        required: ["values"],
        additionalProperties: false,
      },
      async handler(args) {
        const selected = await controller.selectOption(requireTarget(args), (args.values as string[]) ?? [])
        return json({ selected })
      },
    },
    {
      name: "browser_take_screenshot",
      title: "Screenshot",
      description: "Capture a PNG/JPEG screenshot. Every screenshot is stored as a hashed artifact for later inspection.",
      inputSchema: {
        type: "object",
        properties: {
          fullPage: { type: "boolean", default: false },
          type: { type: "string", enum: ["png", "jpeg"], default: "png" },
          quality: { type: "integer", minimum: 1, maximum: 100 },
          name: { type: "string" },
        },
        additionalProperties: false,
      },
      async handler(args) {
        const shot = await controller.screenshot({
          fullPage: args.fullPage === true,
          type: (args.type as "png" | "jpeg") ?? "png",
          quality: typeof args.quality === "number" ? args.quality : undefined,
          name: typeof args.name === "string" ? args.name : undefined,
        })
        return {
          content: [image(shot.bytes, shot.mimeType), text(`artifact: ${shot.artifact}`)],
          structuredContent: { artifact: shot.artifact, bytes: shot.bytes.byteLength, mimeType: shot.mimeType },
        }
      },
    },
    {
      name: "browser_evaluate",
      title: "Evaluate JavaScript",
      description: "Evaluate a JavaScript function in the page, optionally scoped to an element (the function receives the element as its first argument).",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: {
          function: { type: "string", description: "Function source, e.g. () => document.title or (el) => el.textContent" },
          ...targetProperties,
        },
        required: ["function"],
        additionalProperties: false,
      },
      async handler(args) {
        const hasTarget = args.ref !== undefined || args.selector !== undefined || args.element !== undefined
        const value = await controller.evaluate(String(args.function), hasTarget ? targetOf(args) : undefined)
        return json({ result: value })
      },
    },
    {
      name: "browser_console_messages",
      title: "Console messages",
      description: "Read console messages and uncaught page errors captured since the page opened.",
      inputSchema: {
        type: "object",
        properties: { level: { type: "string", enum: ["debug", "info", "log", "warning", "error"] } },
        additionalProperties: false,
      },
      async handler(args) {
        const messages = await controller.consoleMessages(typeof args.level === "string" ? args.level : undefined)
        return {
          content: [text(messages.length === 0 ? "no console messages" : messages.map((message) => `[${message.type}] ${message.text}`).join("\n"))],
          structuredContent: { count: messages.length, messages },
        }
      },
    },
    {
      name: "browser_network_requests",
      title: "Network requests",
      description: "List network requests with status, type, size and duration.",
      inputSchema: {
        type: "object",
        properties: { includeStatic: { type: "boolean", default: true } },
        additionalProperties: false,
      },
      async handler(args) {
        const requests = await controller.networkRequests({ includeStatic: args.includeStatic !== false })
        return json({ count: requests.length, requests: requests.slice(-200) })
      },
    },
    {
      name: "browser_network_request",
      title: "Network request detail",
      description: "Full detail and body for a single request index from browser_network_requests.",
      inputSchema: {
        type: "object",
        properties: { index: { type: "integer", minimum: 0 } },
        required: ["index"],
        additionalProperties: false,
      },
      async handler(args) {
        return json(await controller.networkRequest(Number(args.index)))
      },
    },
    {
      name: "browser_tabs",
      title: "Tabs",
      description: "List, open, close or activate browser tabs.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["list", "new", "close", "select"], default: "list" },
          index: { type: "integer", minimum: 0 },
        },
        required: ["action"],
        additionalProperties: false,
      },
      async handler(args) {
        const result = await controller.tabs((args.action as "list") ?? "list", typeof args.index === "number" ? args.index : undefined)
        return json(result)
      },
    },
    {
      name: "browser_resize",
      title: "Resize viewport",
      description: "Resize the viewport for responsive checks.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: { width: { type: "integer", minimum: 100, maximum: 8000 }, height: { type: "integer", minimum: 100, maximum: 8000 } },
        required: ["width", "height"],
        additionalProperties: false,
      },
      async handler(args) {
        await controller.resize(Number(args.width), Number(args.height))
        return ok(`viewport ${Number(args.width)}x${Number(args.height)}`)
      },
    },
    {
      name: "browser_wait_for",
      title: "Wait",
      description: "Wait for text to appear/disappear, or simply wait a number of milliseconds.",
      inputSchema: {
        type: "object",
        properties: {
          text: { type: "string" },
          textGone: { type: "string" },
          time: { type: "integer", minimum: 0, maximum: 60_000 },
          timeoutMs: { type: "integer", minimum: 100, maximum: 120_000 },
        },
        additionalProperties: false,
      },
      async handler(args) {
        await controller.waitFor({
          text: typeof args.text === "string" ? args.text : undefined,
          textGone: typeof args.textGone === "string" ? args.textGone : undefined,
          timeMs: typeof args.time === "number" ? args.time : undefined,
          timeoutMs: typeof args.timeoutMs === "number" ? args.timeoutMs : undefined,
        })
        return ok("wait complete")
      },
    },
    {
      name: "browser_file_upload",
      title: "Upload files",
      description: "Attach files to the page's file input. Paths must be inside the sandbox upload policy.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: { paths: { type: "array", items: { type: "string" }, maxItems: 20 } },
        required: ["paths"],
        additionalProperties: false,
      },
      async handler(args) {
        await controller.upload((args.paths as string[]) ?? [])
        return json({ uploaded: (args.paths as string[]) ?? [] })
      },
    },
    {
      name: "browser_drag",
      title: "Drag and drop",
      description: "Drag one element onto another using real pointer events.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: {
          startRef: { type: "string" },
          startSelector: { type: "string" },
          endRef: { type: "string" },
          endSelector: { type: "string" },
        },
        required: ["startRef", "endRef"],
        additionalProperties: false,
      },
      async handler(args) {
        await controller.drag({ ref: String(args.startRef), selector: args.startSelector as string | undefined }, { ref: String(args.endRef), selector: args.endSelector as string | undefined })
        return ok("dropped")
      },
    },
    {
      name: "browser_handle_dialog",
      title: "Handle dialog",
      description: "Accept or dismiss an open JavaScript dialog (alert/confirm/prompt).",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: { accept: { type: "boolean" }, promptText: { type: "string" } },
        required: ["accept"],
        additionalProperties: false,
      },
      async handler(args) {
        await controller.handleDialog({ accept: args.accept === true, promptText: typeof args.promptText === "string" ? args.promptText : undefined })
        return ok(args.accept === true ? "accepted" : "dismissed")
      },
    },
    {
      name: "browser_storage_state",
      title: "Storage state",
      description: "Export cookies and localStorage for the current origin.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      async handler() {
        return json(await controller.storageState())
      },
    },
    {
      name: "browser_route",
      title: "Mock route",
      description: "Intercept matching requests and fulfil them with a canned response, or abort them.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: {
          pattern: { type: "string" },
          status: { type: "integer", minimum: 100, maximum: 599 },
          body: { type: "string" },
          contentType: { type: "string" },
          abort: { type: "boolean", default: false },
        },
        required: ["pattern"],
        additionalProperties: false,
      },
      async handler(args) {
        await controller.route(String(args.pattern), {
          status: typeof args.status === "number" ? args.status : undefined,
          body: typeof args.body === "string" ? args.body : undefined,
          contentType: typeof args.contentType === "string" ? args.contentType : undefined,
          abort: args.abort === true,
        })
        return ok(`route installed for ${String(args.pattern)}`)
      },
    },
    {
      name: "browser_trace",
      title: "Trace",
      description: "Start or stop a Chrome trace (with screenshots) stored as an artifact.",
      mutating: true,
      inputSchema: {
        type: "object",
        properties: { action: { type: "string", enum: ["start", "stop"] }, name: { type: "string" } },
        required: ["action"],
        additionalProperties: false,
      },
      async handler(args) {
        return json(await controller.trace(args.action as "start" | "stop", typeof args.name === "string" ? args.name : undefined))
      },
    },
    {
      name: "browser_metrics",
      title: "Metrics and artifacts",
      description: "Return runtime metrics (latency histograms, counters), the artifact index and page count.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      async handler() {
        return json(controller.metricsSnapshot())
      },
    },
    {
      name: "browser_close",
      title: "Close browser",
      description: "Close the browser, release the profile and stop all pages.",
      mutating: true,
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      async handler() {
        await controller.close()
        return ok("browser closed")
      },
    },
  ]
}
