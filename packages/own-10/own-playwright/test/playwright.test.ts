// Copyright (c) 2027 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Browser, CdpConnection, PlaywrightError, type CdpTransport } from '../src/index.ts'

interface FakeElement {
  textContent: string
  value: string
  clicks: number
  offsetParent: object | null
  click(): void
}

function element(textContent: string, visible = true): FakeElement {
  return {
    textContent,
    value: '',
    clicks: 0,
    offsetParent: visible ? {} : null,
    click() {
      this.clicks++
    },
  }
}

interface FakePageState {
  url: string
  title: string
  html: string
  elements: Record<string, FakeElement>
  closed: boolean
}

class FakeCdpServer implements CdpTransport {
  private handler?: (data: string) => void
  private closeHandler?: () => void
  readonly state: FakePageState = {
    url: 'about:blank',
    title: 'Fake Page',
    html: '<html><body>hello</body></html>',
    elements: {
      'h1': element('Welcome'),
      'button.primary': element('Go'),
      'input[name=q]': element(''),
      'div.hidden': element('secret', false),
    },
    closed: false,
  }
  readonly methods: string[] = []
  private sessionCounter = 0

  send(data: string): void {
    const message = JSON.parse(data) as { id: number; method: string; params: Record<string, unknown> }
    this.methods.push(message.method)
    const reply = (result: unknown) => this.handler?.(JSON.stringify({ id: message.id, result }))
    const fail = (text: string) => this.handler?.(JSON.stringify({ id: message.id, error: { message: text, code: -32000 } }))
    switch (message.method) {
      case 'Browser.getVersion':
        reply({ product: 'HeadlessChrome/120.0' })
        return
      case 'Target.createTarget':
        reply({ targetId: `target-${++this.sessionCounter}` })
        return
      case 'Target.attachToTarget':
        reply({ sessionId: `session-${this.sessionCounter}` })
        return
      case 'Target.closeTarget':
        this.state.closed = true
        reply({ success: true })
        return
      case 'Page.enable':
      case 'Runtime.enable':
      case 'Emulation.setDeviceMetricsOverride':
      case 'Input.dispatchKeyEvent':
        reply({})
        return
      case 'Page.navigate':
        this.state.url = String(message.params.url)
        reply({ frameId: 'frame-1' })
        this.handler?.(JSON.stringify({ method: 'Runtime.consoleAPICalled', params: { type: 'log', args: [{ value: `navigated ${this.state.url}` }] } }))
        this.handler?.(JSON.stringify({ method: 'Page.frameNavigated', params: { frame: { url: this.state.url } } }))
        return
      case 'Page.captureScreenshot':
        reply({ data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64') })
        return
      case 'Runtime.evaluate': {
        const expression = String(message.params.expression)
        const document = {
          title: this.state.title,
          readyState: 'complete',
          body: { textContent: 'hello body' },
          documentElement: { outerHTML: this.state.html },
          querySelector: (selector: string) => this.state.elements[selector] ?? null,
          querySelectorAll: (selector: string) => (this.state.elements[selector] ? [this.state.elements[selector]] : []),
        }
        try {
          const fn = new Function('document', 'location', `return (${expression})`)
          const value = fn(document, { href: this.state.url })
          reply({ result: { type: typeof value, value: value === undefined ? null : value } })
        } catch (error) {
          reply({ result: { type: 'object', subtype: 'error' }, exceptionDetails: { text: 'eval failed', exception: { description: (error as Error).message } } })
        }
        return
      }
      default:
        fail(`unsupported method ${message.method}`)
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

  push(method: string, params: unknown): void {
    this.handler?.(JSON.stringify({ method, params }))
  }
}

const cleanups: Array<() => void> = []
afterEach(async () => {
  while (cleanups.length > 0) cleanups.pop()!()
})

async function setup(): Promise<{ server: FakeCdpServer; browser: Browser }> {
  const server = new FakeCdpServer()
  const browser = await Browser.connect({ transport: server })
  cleanups.push(() => void browser.close())
  return { server, browser }
}

describe('connection', () => {
  test('reads browser version and creates pages', async () => {
    const { server, browser } = await setup()
    expect(browser.version).toBe('HeadlessChrome/120.0')
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } })
    expect(page.targetId).toBe('target-1')
    expect(page.sessionId).toBe('session-1')
    expect(browser.pagesList()).toHaveLength(1)
    expect(server.methods).toContain('Emulation.setDeviceMetricsOverride')
    expect(browser.metrics.pagesCreated).toBe(1)
  })

  test('rejects commands after the connection closes', async () => {
    const { server } = await setup()
    const connection = await CdpConnection.connect({ transport: server })
    connection.close()
    await expect(connection.send('Browser.getVersion')).rejects.toThrow('closed')
  })

  test('times out unanswered commands', async () => {
    const server = new FakeCdpServer()
    const connection = new CdpConnection(server, 100)
    server.onMessage(() => undefined)
    await expect(connection.send('Browser.getVersion')).rejects.toBeInstanceOf(PlaywrightError)
    expect(connection.metrics.timeouts).toBe(1)
  })
})

describe('pages', () => {
  test('navigates and reads url, title and content', async () => {
    const { browser, server } = await setup()
    const page = await browser.newPage()
    await page.goto('https://example.com/zyraxon')
    expect(server.state.url).toBe('https://example.com/zyraxon')
    expect(await page.url()).toBe('https://example.com/zyraxon')
    expect(await page.title()).toBe('Fake Page')
    expect(await page.content()).toContain('<html>')
    expect(browser.metrics.navigations).toBe(1)
  })

  test('captures console messages', async () => {
    const { browser } = await setup()
    const page = await browser.newPage()
    const messages: string[] = []
    page.on('console', (message: { text: string }) => messages.push(message.text))
    await page.goto('https://example.com')
    expect(page.consoleMessages[0]!.text).toContain('navigated')
    expect(messages.length).toBeGreaterThan(0)
  })

  test('evaluates expressions and functions', async () => {
    const { browser } = await setup()
    const page = await browser.newPage()
    expect(await page.evaluate<number>('1 + 1')).toBe(2)
    expect(await page.evaluate<string>('document.title')).toBe('Fake Page')
    expect(await page.evaluate<number>(() => 6 * 7)).toBe(42)
    await expect(page.evaluate('(() => { throw new Error("boom") })()')).rejects.toThrow('boom')
  })

  test('takes screenshots and writes them to disk', async () => {
    const { browser } = await setup()
    const page = await browser.newPage()
    const dir = mkdtempSync(join(tmpdir(), 'own-pw-'))
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }))
    const path = join(dir, 'shot.png')
    const bytes = await page.screenshot({ path })
    expect(bytes.length).toBeGreaterThan(4)
    expect(existsSync(path)).toBe(true)
    expect(readFileSync(path).subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    expect(browser.metrics.screenshots).toBe(1)
  })

  test('closes pages and marks them closed', async () => {
    const { browser } = await setup()
    const page = await browser.newPage()
    await page.close()
    expect(page.isClosed).toBe(true)
    expect(browser.pagesList()).toHaveLength(0)
    await expect(page.goto('https://example.com')).rejects.toThrow('closed')
  })
})

describe('locators', () => {
  test('reads text, visibility and count', async () => {
    const { browser } = await setup()
    const page = await browser.newPage()
    expect(await page.textContent('h1')).toBe('Welcome')
    expect(await page.isVisible('h1')).toBe(true)
    expect(await page.locator('div.hidden').isVisible()).toBe(false)
    expect(await page.locator('h1').count()).toBe(1)
    expect(await page.locator('missing').count()).toBe(0)
    expect(page.locator('h1')).toBe(page.locator('h1'))
  })

  test('clicks and fills elements', async () => {
    const { browser, server } = await setup()
    const page = await browser.newPage()
    await page.click('button.primary')
    expect(server.state.elements['button.primary']!.clicks).toBe(1)
    await page.fill('input[name=q]', 'zyraxon')
    expect(server.state.elements['input[name=q]']!.value).toBe('zyraxon')
    page.defaultTimeout = 150
    await expect(page.click('missing')).rejects.toThrow('timed out')
  })

  test('waits for selectors with a timeout', async () => {
    const { browser } = await setup()
    const page = await browser.newPage()
    const locator = await page.waitForSelector('h1', { timeoutMs: 200 })
    expect(locator.selector).toBe('h1')
    await expect(page.waitForSelector('missing', { timeoutMs: 100 })).rejects.toThrow('timed out')
  })
})
