// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { Browser, type CdpTransport } from '@zyraxon-ai/own-desktop-playwright'
import { McpBrowserServer, TOOLS, createMcpBrowserServer } from '../src/index.ts'

class FakeCdpTransport implements CdpTransport {
  private handler?: (data: string) => void
  private closeHandler?: () => void
  url = 'about:blank'
  readonly title = 'ZYRAXON Test Page'
  readonly elements: Record<string, { textContent: string; value: string; clicks: number; offsetParent: object | null; click(): void }> = {
    'h1': { textContent: 'Dashboard', value: '', clicks: 0, offsetParent: {}, click() { this.clicks++ } },
    'button#go': { textContent: 'Go', value: '', clicks: 0, offsetParent: {}, click() { this.clicks++ } },
    'input#search': { textContent: '', value: '', clicks: 0, offsetParent: {}, click() { this.clicks++ } },
  }
  navigations: string[] = []
  screenshots = 0

  send(data: string): void {
    const message = JSON.parse(data) as { id: number; method: string; params: Record<string, unknown> }
    const reply = (result: unknown) => this.handler?.(JSON.stringify({ id: message.id, result }))
    switch (message.method) {
      case 'Browser.getVersion':
        reply({ product: 'HeadlessChrome/121.0' })
        return
      case 'Target.createTarget':
        reply({ targetId: 't1' })
        return
      case 'Target.attachToTarget':
        reply({ sessionId: 's1' })
        return
      case 'Target.closeTarget':
        reply({ success: true })
        return
      case 'Page.navigate':
        this.url = String(message.params.url)
        this.navigations.push(this.url)
        reply({ frameId: 'f1' })
        return
      case 'Page.captureScreenshot':
        this.screenshots++
        reply({ data: Buffer.from('fake-png').toString('base64') })
        return
      case 'Runtime.evaluate': {
        const expression = String(message.params.expression)
        const document = {
          title: this.title,
          readyState: 'complete',
          body: { textContent: 'Dashboard content' },
          documentElement: { outerHTML: '<html>dashboard</html>' },
          querySelector: (selector: string) => this.elements[selector] ?? null,
          querySelectorAll: (selector: string) => (this.elements[selector] ? [this.elements[selector]] : []),
        }
        try {
          const fn = new Function('document', 'location', `return (${expression})`)
          const value = fn(document, { href: this.url })
          reply({ result: { type: typeof value, value: value === undefined ? null : value } })
        } catch (error) {
          reply({ result: { type: 'object' }, exceptionDetails: { text: 'failed', exception: { description: (error as Error).message } } })
        }
        return
      }
      default:
        reply({})
    }
  }

  close(): void {
    this.closeHandler?.()
  }

  onMessage(handler: (data: string) => void): void {
    this.handler = handler
  }

  onClose(handler: () => void): void {
    this.closeHandler = handler
  }
}

const browsers: Browser[] = []
afterEach(async () => {
  while (browsers.length > 0) await browsers.pop()!.close().catch(() => undefined)
})

async function setup(): Promise<{ transport: FakeCdpTransport; server: McpBrowserServer; browser: Browser }> {
  const transport = new FakeCdpTransport()
  const browser = await Browser.connect({ transport })
  browsers.push(browser)
  const server = createMcpBrowserServer({ browser })
  return { transport, server, browser }
}

let nextId = 1
async function call(server: McpBrowserServer, method: string, params: Record<string, unknown> = {}) {
  return server.handle({ jsonrpc: '2.0', id: nextId++, method, params })
}

describe('protocol', () => {
  test('initializes and lists tools', async () => {
    const { server } = await setup()
    const init = await call(server, 'initialize', { protocolVersion: '2024-11-05' })
    expect(init.result).toMatchObject({ protocolVersion: '2024-11-05', serverInfo: { name: 'zyraxon-browser' } })
    const list = await call(server, 'tools/list')
    const tools = (list.result as { tools: { name: string }[] }).tools
    expect(tools.map((tool) => tool.name)).toEqual(TOOLS.map((tool) => tool.name))
    expect(tools.length).toBe(9)
    expect(server.metrics.sessions).toBe(1)
  })

  test('rejects tool calls before initialize', async () => {
    const { server } = await setup()
    const response = await call(server, 'tools/call', { name: 'browser_snapshot', arguments: {} })
    expect(response.error?.code).toBe(-32002)
    expect(server.metrics.errors).toBe(1)
  })

  test('handles unknown methods and tools', async () => {
    const { server } = await setup()
    await call(server, 'initialize')
    expect((await call(server, 'does/not/exist')).error?.code).toBe(-32601)
    expect((await call(server, 'tools/call', { name: 'browser_nope', arguments: {} })).error?.code).toBe(-32602)
    expect((await call(server, 'tools/call', { name: 'browser_navigate', arguments: {} })).error?.message).toContain('missing argument: url')
  })

  test('ping and invalid requests', async () => {
    const { server } = await setup()
    expect((await server.handle({ jsonrpc: '2.0', id: 1, method: 'ping' })).result).toEqual({})
    const invalid = await server.handle({ jsonrpc: '1.0', id: 2, method: 'ping' } as never)
    expect(invalid.error?.code).toBe(-32600)
  })
})

describe('tools', () => {
  test('navigates, snapshots and evaluates', async () => {
    const { server, transport } = await setup()
    await call(server, 'initialize')
    const navigate = await call(server, 'tools/call', { name: 'browser_navigate', arguments: { url: 'https://example.com/app' } })
    expect(JSON.stringify(navigate.result)).toContain('https://example.com/app')
    expect(transport.navigations).toEqual(['https://example.com/app'])

    const snapshot = await call(server, 'tools/call', { name: 'browser_snapshot', arguments: {} })
    const text = (snapshot.result as { content: { text: string }[] }).content[0]!.text
    expect(text).toContain('# ZYRAXON Test Page')
    expect(text).toContain('Dashboard content')

    const evaluated = await call(server, 'tools/call', { name: 'browser_evaluate', arguments: { expression: '1 + 2' } })
    expect((evaluated.result as { content: { text: string }[] }).content[0]!.text).toBe('3')
  })

  test('clicks, types, waits and lists tabs', async () => {
    const { server, transport } = await setup()
    await call(server, 'initialize')
    await call(server, 'tools/call', { name: 'browser_click', arguments: { selector: 'button#go' } })
    expect(transport.elements['button#go']!.clicks).toBe(1)
    await call(server, 'tools/call', { name: 'browser_type', arguments: { selector: 'input#search', text: 'zyraxon' } })
    expect(transport.elements['input#search']!.value).toBe('zyraxon')
    const waited = await call(server, 'tools/call', { name: 'browser_wait_for', arguments: { selector: 'h1', timeoutMs: 500 } })
    expect(JSON.stringify(waited.result)).toContain('Found h1')
    const tabs = await call(server, 'tools/call', { name: 'browser_tabs', arguments: {} })
    expect(JSON.parse((tabs.result as { content: { text: string }[] }).content[0]!.text)).toHaveLength(1)
  })

  test('returns screenshots as image content', async () => {
    const { server, transport } = await setup()
    await call(server, 'initialize')
    const screenshot = await call(server, 'tools/call', { name: 'browser_screenshot', arguments: {} })
    const content = (screenshot.result as { content: { type: string; data: string; mimeType: string }[] }).content[0]!
    expect(content.type).toBe('image')
    expect(content.mimeType).toBe('image/png')
    expect(Buffer.from(content.data, 'base64').toString()).toBe('fake-png')
    expect(transport.screenshots).toBe(1)
  })

  test('closes the active tab', async () => {
    const { server, browser } = await setup()
    await call(server, 'initialize')
    await call(server, 'tools/call', { name: 'browser_navigate', arguments: { url: 'https://example.com' } })
    expect(browser.pagesList()).toHaveLength(1)
    const closed = await call(server, 'tools/call', { name: 'browser_close', arguments: {} })
    expect(JSON.stringify(closed.result)).toContain('Tab closed')
    expect(browser.pagesList()).toHaveLength(0)
  })

  test('shutdown closes the browser', async () => {
    const { server, browser } = await setup()
    await call(server, 'initialize')
    await call(server, 'tools/call', { name: 'browser_navigate', arguments: { url: 'https://example.com' } })
    await call(server, 'shutdown')
    expect(browser.pagesList()).toHaveLength(0)
  })
})

describe('stdio serving', () => {
  test('processes newline-delimited requests', async () => {
    const { server } = await setup()
    const chunks: string[] = []
    async function* input() {
      yield `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' })}\n${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`
    }
    const serving = new McpBrowserServer({
      browser: (server as unknown as { browser: Browser }).browser,
      input: input(),
      output: { write: (chunk: string) => chunks.push(chunk) },
    })
    await serving.serve()
    expect(chunks).toHaveLength(2)
    expect(JSON.parse(chunks[0]!).id).toBe(1)
    expect(JSON.parse(chunks[1]!).result.tools).toHaveLength(9)
  })
})
