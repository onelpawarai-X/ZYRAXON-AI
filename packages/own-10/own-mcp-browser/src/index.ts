// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * MCP browser server.
 *
 * Replaces `@playwright/mcp` with a Model Context Protocol server exposing
 * browser tools (navigate, click, type, snapshot, evaluate, screenshot, tabs,
 * wait, close) backed by our own browser automation client. The JSON-RPC
 * transport is injectable, so the server runs over stdio, a socket or in-process.
 */
import { Browser, PlaywrightError, type Page } from '@zyraxon-ai/own-desktop-playwright'

export interface JsonRpcRequest {
  jsonrpc: '2.0'
  id?: number | string | null
  method: string
  params?: Record<string, unknown>
}

export interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: number | string | null
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

export interface ToolContent {
  type: 'text' | 'image'
  text?: string
  data?: string
  mimeType?: string
}

export interface ToolDefinition {
  name: string
  description: string
  inputSchema: {
    type: 'object'
    properties: Record<string, { type: string; description: string; enum?: string[]; default?: unknown }>
    required?: string[]
  }
}

export interface McpMetrics {
  requests: number
  toolCalls: number
  errors: number
  sessions: number
}

export class McpError extends Error {
  constructor(message: string, readonly code = -32603) {
    super(message)
    this.name = 'McpError'
  }
}

export const TOOLS: readonly ToolDefinition[] = [
  {
    name: 'browser_navigate',
    description: 'Navigate the active tab to a URL.',
    inputSchema: { type: 'object', properties: { url: { type: 'string', description: 'Absolute URL to open' } }, required: ['url'] },
  },
  {
    name: 'browser_snapshot',
    description: 'Capture the current page as a text snapshot (title, URL and body text).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'browser_click',
    description: 'Click an element matching a CSS selector.',
    inputSchema: { type: 'object', properties: { selector: { type: 'string', description: 'CSS selector' } }, required: ['selector'] },
  },
  {
    name: 'browser_type',
    description: 'Fill an input or textarea with text.',
    inputSchema: {
      type: 'object',
      properties: { selector: { type: 'string', description: 'CSS selector' }, text: { type: 'string', description: 'Text to type' } },
      required: ['selector', 'text'],
    },
  },
  {
    name: 'browser_evaluate',
    description: 'Evaluate a JavaScript expression in the page.',
    inputSchema: { type: 'object', properties: { expression: { type: 'string', description: 'Expression to evaluate' } }, required: ['expression'] },
  },
  {
    name: 'browser_screenshot',
    description: 'Capture a PNG screenshot of the page.',
    inputSchema: { type: 'object', properties: { fullPage: { type: 'boolean', description: 'Capture the full page', default: false } } },
  },
  {
    name: 'browser_wait_for',
    description: 'Wait for a selector to appear.',
    inputSchema: {
      type: 'object',
      properties: { selector: { type: 'string', description: 'CSS selector' }, timeoutMs: { type: 'number', description: 'Timeout in ms', default: 5000 } },
      required: ['selector'],
    },
  },
  {
    name: 'browser_tabs',
    description: 'List open tabs.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'browser_close',
    description: 'Close the active tab.',
    inputSchema: { type: 'object', properties: {} },
  },
]

export interface McpServerOptions {
  browser?: Browser
  /** Browser connection options used when no browser is supplied. */
  connection?: { wsEndpoint?: string }
  input?: AsyncIterable<string>
  output?: { write(chunk: string): unknown }
}

export class McpBrowserServer {
  readonly metrics: McpMetrics = { requests: 0, toolCalls: 0, errors: 0, sessions: 0 }
  private browser?: Browser
  private page?: Page
  private readonly options: McpServerOptions
  private initialized = false

  constructor(options: McpServerOptions = {}) {
    this.options = options
    this.browser = options.browser
  }

  tools(): ToolDefinition[] {
    return [...TOOLS]
  }

  private async ensurePage(): Promise<Page> {
    if (this.page && !this.page.isClosed) return this.page
    if (!this.browser) {
      if (!this.options.connection) throw new McpError('no browser configured', -32000)
      this.browser = await Browser.connect(this.options.connection)
    }
    this.page = await this.browser.newPage()
    return this.page
  }

  async handle(request: JsonRpcRequest): Promise<JsonRpcResponse> {
    this.metrics.requests++
    const id = request.id ?? null
    try {
      if (request.jsonrpc !== '2.0' || typeof request.method !== 'string') throw new McpError('invalid JSON-RPC request', -32600)
      switch (request.method) {
        case 'initialize': {
          this.initialized = true
          this.metrics.sessions++
          return {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: '2024-11-05',
              capabilities: { tools: { listChanged: false } },
              serverInfo: { name: 'zyraxon-browser', version: '1.0.0' },
            },
          }
        }
        case 'notifications/initialized':
          return { jsonrpc: '2.0', id, result: {} }
        case 'ping':
          return { jsonrpc: '2.0', id, result: {} }
        case 'tools/list':
          return { jsonrpc: '2.0', id, result: { tools: this.tools() } }
        case 'tools/call': {
          if (!this.initialized) throw new McpError('server not initialized', -32002)
          const params = request.params ?? {}
          const name = String(params.name ?? '')
          const args = (params.arguments ?? {}) as Record<string, unknown>
          const content = await this.callTool(name, args)
          this.metrics.toolCalls++
          return { jsonrpc: '2.0', id, result: { content, isError: false } }
        }
        case 'shutdown':
          await this.browser?.close()
          return { jsonrpc: '2.0', id, result: {} }
        default:
          throw new McpError(`method not found: ${request.method}`, -32601)
      }
    } catch (error) {
      this.metrics.errors++
      const code = error instanceof McpError ? error.code : -32603
      const message = error instanceof Error ? error.message : String(error)
      return { jsonrpc: '2.0', id, error: { code, message } }
    }
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<ToolContent[]> {
    const tool = TOOLS.find((entry) => entry.name === name)
    if (!tool) throw new McpError(`unknown tool: ${name}`, -32602)
    for (const required of tool.inputSchema.required ?? []) {
      if (args[required] === undefined) throw new McpError(`missing argument: ${required}`, -32602)
    }
    switch (name) {
      case 'browser_navigate': {
        const page = await this.ensurePage()
        await page.goto(String(args.url))
        return [{ type: 'text', text: `Navigated to ${await page.url()}` }]
      }
      case 'browser_snapshot': {
        const page = await this.ensurePage()
        const title = await page.title()
        const url = await page.url()
        const text = (await page.evaluate('document.body ? document.body.textContent : ""')) as string
        return [{ type: 'text', text: `# ${title}\n${url}\n\n${String(text).trim()}` }]
      }
      case 'browser_click': {
        const page = await this.ensurePage()
        await page.click(String(args.selector))
        return [{ type: 'text', text: `Clicked ${String(args.selector)}` }]
      }
      case 'browser_type': {
        const page = await this.ensurePage()
        await page.fill(String(args.selector), String(args.text))
        return [{ type: 'text', text: `Typed into ${String(args.selector)}` }]
      }
      case 'browser_evaluate': {
        const page = await this.ensurePage()
        const value = await page.evaluate(String(args.expression))
        return [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }]
      }
      case 'browser_screenshot': {
        const page = await this.ensurePage()
        const bytes = await page.screenshot({ format: 'png', fullPage: args.fullPage === true })
        return [{ type: 'image', data: Buffer.from(bytes).toString('base64'), mimeType: 'image/png' }]
      }
      case 'browser_wait_for': {
        const page = await this.ensurePage()
        await page.waitForSelector(String(args.selector), { timeoutMs: Number(args.timeoutMs ?? 5000) })
        return [{ type: 'text', text: `Found ${String(args.selector)}` }]
      }
      case 'browser_tabs': {
        const pages = this.browser?.pagesList() ?? []
        const tabs = await Promise.all(pages.map(async (page) => ({ url: await page.url().catch(() => ''), closed: page.isClosed })))
        return [{ type: 'text', text: JSON.stringify(tabs) }]
      }
      case 'browser_close': {
        if (this.page && !this.page.isClosed) await this.page.close()
        this.page = undefined
        return [{ type: 'text', text: 'Tab closed' }]
      }
      default:
        throw new McpError(`unhandled tool: ${name}`, -32602)
    }
  }

  /** Serve newline-delimited JSON-RPC until the input stream ends. */
  async serve(): Promise<void> {
    const input = this.options.input
    const output = this.options.output ?? process.stdout
    if (!input) throw new McpError('serve() requires an input stream', -32603)
    let buffer = ''
    for await (const chunk of input) {
      buffer += chunk
      let newline = buffer.indexOf('\n')
      while (newline >= 0) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (line) {
          const response = await this.handle(JSON.parse(line) as JsonRpcRequest)
          output.write(`${JSON.stringify(response)}\n`)
        }
        newline = buffer.indexOf('\n')
      }
    }
  }
}

export function createMcpBrowserServer(options: McpServerOptions = {}): McpBrowserServer {
  return new McpBrowserServer(options)
}

export { PlaywrightError }
