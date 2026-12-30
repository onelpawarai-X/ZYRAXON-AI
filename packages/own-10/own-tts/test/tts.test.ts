// Copyright (c) 2026 onelpawarai. All rights reserved.

import { afterEach, describe, expect, test } from 'bun:test'
import { WebSocketServer } from '@zyraxon-ai/own-desktop-ws'
import {
  EdgeTts,
  TtsError,
  VOICES,
  buildSSML,
  chunkText,
  escapeXml,
  listVoices,
  resolveVoice,
} from '../src/index.ts'

const servers: WebSocketServer[] = []
afterEach(() => {
  while (servers.length > 0) servers.pop()!.close()
})

const AUDIO = new Uint8Array([0xff, 0xfb, 0x90, 0x00, 0x11, 0x22, 0x33])

function binaryFrame(path: string, payload: Uint8Array | string): Uint8Array {
  const body = typeof payload === 'string' ? new TextEncoder().encode(payload) : payload
  const header = new TextEncoder().encode(`X-RequestId:abc\r\nContent-Type:audio/mpeg\r\nPath:${path}\r\n\r\n`)
  const frame = new Uint8Array(header.length + body.length)
  frame.set(header)
  frame.set(body, header.length)
  return frame
}

interface FakeTts {
  url: string
  received: string[]
  connections: number
}

function fakeTtsServer(options: { failTimes?: number; neverEnd?: boolean } = {}): FakeTts {
  const received: string[] = []
  let failures = 0
  const state: FakeTts = { url: '', received, connections: 0 }
  const server = new WebSocketServer({ port: 0, heartbeatInterval: 0 })
  servers.push(server)
  server.on('connection', (socket: import('@zyraxon-ai/own-desktop-ws').WebSocket) => {
    state.connections++
    socket.on('message', (raw: unknown) => {
      const data = typeof raw === 'string' ? raw : new TextDecoder().decode(raw as Uint8Array)
      received.push(data)
      if (data.includes('Path:speech.config')) {
        if (options.failTimes && failures < options.failTimes) {
          failures++
          socket.close(1011, 'synthetic failure')
          return
        }
        socket.send(binaryFrame('audio', AUDIO))
        socket.send(binaryFrame('audio.metadata', JSON.stringify({
          Metadata: [
            { Type: 'WordBoundary', Data: { text: 'Hello', Offset: 100, Duration: 250 } },
            { Type: 'SentenceBoundary', Data: { text: 'Hello', Offset: 100, Duration: 250 } },
            { Type: 'WordBoundary', Data: { text: 'world', Offset: 400, Duration: 300 } },
          ],
        })))
        if (!options.neverEnd) socket.send('X-RequestId:abc\r\nPath:turn.end\r\n\r\n')
      }
    })
  })
  state.url = `ws://127.0.0.1:${server.address()!.port}`
  return state
}

describe('voices', () => {
  test('lists and filters the catalog', () => {
    expect(VOICES.length).toBeGreaterThan(5)
    expect(listVoices({ locale: 'de-DE' })).toHaveLength(2)
    expect(listVoices({ gender: 'Male', locale: 'en-US' })[0]!.shortName).toBe('en-US-GuyNeural')
    expect(listVoices({ multilingual: true })[0]!.shortName).toBe('en-US-JennyMultilingualNeural')
  })

  test('resolves voices with locale and gender fallbacks', () => {
    expect(resolveVoice({ voice: 'en-US-AriaNeural' }).locale).toBe('en-US')
    expect(resolveVoice({ locale: 'de-DE', gender: 'Male' }).shortName).toBe('de-DE-ConradNeural')
    expect(resolveVoice({ locale: 'en-AU' }).locale.startsWith('en-')).toBe(true)
    expect(resolveVoice({ locale: 'xx-YY' }).shortName).toBeTruthy()
    expect(() => resolveVoice({ voice: 'nope' })).toThrow(TtsError)
  })
})

describe('ssml and chunking', () => {
  test('escapes XML and builds SSML with prosody and style', () => {
    expect(escapeXml('<a & "b">')).toBe('&lt;a &amp; &quot;b&quot;&gt;')
    const ssml = buildSSML('Hi & bye', resolveVoice({ voice: 'en-US-AriaNeural' }), { rate: '+10%', pitch: '-2Hz' }, { name: 'cheerful', degree: 2 })
    expect(ssml).toContain('<prosody rate="+10%" pitch="-2Hz"')
    expect(ssml).toContain('<mstts:express-as style="cheerful" styledegree="2">Hi &amp; bye</mstts:express-as>')
    expect(ssml).toContain('xml:lang="en-US"')
  })

  test('splits on sentence boundaries and byte budgets', () => {
    expect(chunkText('')).toEqual([])
    expect(chunkText('One. Two! Three?')).toEqual(['One. Two! Three?'])
    expect(chunkText('One. Two! Three?', 6)).toEqual(['One.', 'Two!', 'Three?'])
    const long = 'word '.repeat(50)
    const chunks = chunkText(long, 60)
    expect(chunks.length).toBeGreaterThan(1)
    for (const chunk of chunks) expect(new TextEncoder().encode(chunk).length).toBeLessThanOrEqual(60)
    expect(chunks.join(' ').replace(/\s+/g, ' ').trim()).toBe(long.trim())
  })
})

describe('synthesis', () => {
  test('streams audio and word boundaries over a real socket', async () => {
    const fake = fakeTtsServer()
    const tts = new EdgeTts({ endpoint: fake.url })
    const boundaries: unknown[] = []
    tts.on('audio', (chunk: Uint8Array) => boundaries.push(chunk.length))
    const result = await tts.synthesize({ text: 'Hello world.', voice: 'en-US-AriaNeural' })
    expect(result.audio).toEqual(AUDIO)
    expect(result.format).toBe('audio-24khz-48kbitrate-mono-mp3')
    expect(result.voice.shortName).toBe('en-US-AriaNeural')
    expect(result.boundaries.map((entry) => entry.text)).toEqual(['Hello', 'world'])
    expect(boundaries).toEqual([AUDIO.length])
    expect(fake.received[0]).toContain('Path:speech.config')
    expect(fake.received[1]).toContain('Path:ssml')
    expect(fake.received[1]).toContain('Hello world.')
    expect(tts.metrics.bytes).toBe(AUDIO.length)
    expect(tts.metrics.chunks).toBe(1)
  })

  test('sends one SSML message per chunk', async () => {
    const fake = fakeTtsServer()
    const tts = new EdgeTts({ endpoint: fake.url })
    const sentence = 'This sentence is repeated to exceed the chunk budget. '
    const result = await tts.synthesize({ text: sentence.repeat(90) })
    expect(result.chunks).toBeGreaterThan(1)
    expect(fake.received.filter((message) => message.includes('Path:ssml'))).toHaveLength(result.chunks)
  })

  test('retries failed connections and reports attempts', async () => {
    const fake = fakeTtsServer({ failTimes: 1 })
    const tts = new EdgeTts({ endpoint: fake.url })
    const result = await tts.synthesize({ text: 'Retry me.', retries: 2 })
    expect(result.attempts).toBe(2)
    expect(tts.metrics.retries).toBe(1)
    expect(fake.connections).toBe(2)
  })

  test('times out and surfaces TtsError', async () => {
    const fake = fakeTtsServer({ neverEnd: true })
    const tts = new EdgeTts({ endpoint: fake.url })
    await expect(tts.synthesize({ text: 'slow', timeoutMs: 200, retries: 0 })).rejects.toThrow('timed out')
    expect(tts.metrics.timeouts).toBe(1)
  })

  test('rejects empty text', async () => {
    const fake = fakeTtsServer()
    const tts = new EdgeTts({ endpoint: fake.url })
    await expect(tts.synthesize({ text: '   ' })).rejects.toThrow('text is empty')
  })

  test('writes audio to a file', async () => {
    const fake = fakeTtsServer()
    const tts = new EdgeTts({ endpoint: fake.url })
    const path = `/tmp/zyraxon-tts-${Date.now()}.mp3`
    const result = await tts.synthesizeToFile({ text: 'File output.' }, path)
    const written = new Uint8Array(await Bun.file(path).arrayBuffer())
    expect(Buffer.from(written).equals(Buffer.from(result.audio))).toBe(true)
    await Bun.file(path).delete()
  })
})
