// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * Text-to-speech client for the Microsoft Edge read-aloud service.
 *
 * Replaces `msedge-tts` using our own WebSocket implementation: voice catalog
 * and locale matching, SSML generation, sentence-aware chunking, streaming audio
 * assembly, word-boundary metadata, retries with backoff and metrics.
 */
import { createHash, randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { createWebSocket, type WebSocket } from '@zyraxon-ai/own-desktop-ws'

export const DEFAULT_ENDPOINT =
  'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1'
export const DEFAULT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4'
export const OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3'
export const MAX_CHUNK_BYTES = 4000

export interface Voice {
  name: string
  shortName: string
  locale: string
  gender: 'Male' | 'Female'
  friendlyName: string
  multilingual?: boolean
}

export interface VoiceQuery {
  locale?: string
  gender?: 'Male' | 'Female'
  name?: string
  multilingual?: boolean
}

export interface Prosody {
  /** e.g. "+10%", "-5%", "default" */
  rate?: string
  pitch?: string
  volume?: string
}

export interface SynthesizeOptions {
  text: string
  voice?: string
  locale?: string
  gender?: 'Male' | 'Female'
  prosody?: Prosody
  outputFormat?: string
  /** Extra SSML inserted before the text (e.g. `<mstts:express-as>`). */
  style?: { name: string; degree?: number }
  timeoutMs?: number
  retries?: number
}

export interface WordBoundary {
  text: string
  offset: number
  duration: number
}

export interface SynthesisResult {
  audio: Uint8Array
  format: string
  voice: Voice
  boundaries: WordBoundary[]
  chunks: number
  attempts: number
  durationMs: number
}

export interface TtsMetrics {
  requests: number
  chunks: number
  bytes: number
  retries: number
  failures: number
  timeouts: number
}

export class TtsError extends Error {
  constructor(message: string, readonly code: string) {
    super(message)
    this.name = 'TtsError'
  }
}

/** Subset of the Edge voice catalog (en/de/fr/es/ja/zh + multilingual). */
export const VOICES: readonly Voice[] = [
  { name: 'Microsoft Server Speech Text to Speech Voice (en-US, AriaNeural)', shortName: 'en-US-AriaNeural', locale: 'en-US', gender: 'Female', friendlyName: 'Microsoft Aria Online (Natural) - English (United States)' },
  { name: 'Microsoft Server Speech Text to Speech Voice (en-US, GuyNeural)', shortName: 'en-US-GuyNeural', locale: 'en-US', gender: 'Male', friendlyName: 'Microsoft Guy Online (Natural) - English (United States)' },
  { name: 'Microsoft Server Speech Text to Speech Voice (en-GB, SoniaNeural)', shortName: 'en-GB-SoniaNeural', locale: 'en-GB', gender: 'Female', friendlyName: 'Microsoft Sonia Online (Natural) - English (United Kingdom)' },
  { name: 'Microsoft Server Speech Text to Speech Voice (de-DE, KatjaNeural)', shortName: 'de-DE-KatjaNeural', locale: 'de-DE', gender: 'Female', friendlyName: 'Microsoft Katja Online (Natural) - German (Germany)' },
  { name: 'Microsoft Server Speech Text to Speech Voice (de-DE, ConradNeural)', shortName: 'de-DE-ConradNeural', locale: 'de-DE', gender: 'Male', friendlyName: 'Microsoft Conrad Online (Natural) - German (Germany)' },
  { name: 'Microsoft Server Speech Text to Speech Voice (fr-FR, DeniseNeural)', shortName: 'fr-FR-DeniseNeural', locale: 'fr-FR', gender: 'Female', friendlyName: 'Microsoft Denise Online (Natural) - French (France)' },
  { name: 'Microsoft Server Speech Text to Speech Voice (es-ES, ElviraNeural)', shortName: 'es-ES-ElviraNeural', locale: 'es-ES', gender: 'Female', friendlyName: 'Microsoft Elvira Online (Natural) - Spanish (Spain)' },
  { name: 'Microsoft Server Speech Text to Speech Voice (ja-JP, NanamiNeural)', shortName: 'ja-JP-NanamiNeural', locale: 'ja-JP', gender: 'Female', friendlyName: 'Microsoft Nanami Online (Natural) - Japanese (Japan)' },
  { name: 'Microsoft Server Speech Text to Speech Voice (zh-CN, XiaoxiaoNeural)', shortName: 'zh-CN-XiaoxiaoNeural', locale: 'zh-CN', gender: 'Female', friendlyName: 'Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)' },
  { name: 'Microsoft Server Speech Text to Speech Voice (en-US, JennyMultilingualNeural)', shortName: 'en-US-JennyMultilingualNeural', locale: 'en-US', gender: 'Female', friendlyName: 'Microsoft Jenny Online (Multilingual)', multilingual: true },
]

export function listVoices(query: VoiceQuery = {}): Voice[] {
  return VOICES.filter((voice) => {
    if (query.name && voice.shortName !== query.name && voice.name !== query.name) return false
    if (query.locale && voice.locale.toLowerCase() !== query.locale.toLowerCase()) return false
    if (query.gender && voice.gender !== query.gender) return false
    if (query.multilingual !== undefined && Boolean(voice.multilingual) !== query.multilingual) return false
    return true
  })
}

/** Resolve a voice by exact short name, then locale+gender, then language prefix. */
export function resolveVoice(options: { voice?: string; locale?: string; gender?: 'Male' | 'Female' } = {}): Voice {
  if (options.voice) {
    const exact = VOICES.find((voice) => voice.shortName === options.voice || voice.name === options.voice)
    if (exact) return exact
    throw new TtsError(`unknown voice ${options.voice}`, 'voice-not-found')
  }
  const locale = options.locale ?? 'en-US'
  const exact = VOICES.filter((voice) => voice.locale.toLowerCase() === locale.toLowerCase())
  if (exact.length > 0) {
    return (options.gender ? exact.find((voice) => voice.gender === options.gender) : undefined) ?? exact[0]!
  }
  const language = locale.split('-')[0]!.toLowerCase()
  const byLanguage = VOICES.filter((voice) => voice.locale.toLowerCase().startsWith(`${language}-`))
  if (byLanguage.length > 0) {
    return (options.gender ? byLanguage.find((voice) => voice.gender === options.gender) : undefined) ?? byLanguage[0]!
  }
  return (options.gender ? VOICES.find((voice) => voice.gender === options.gender) : undefined) ?? VOICES[0]!
}

export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Split text into chunks at sentence boundaries, respecting the byte budget. */
export function chunkText(text: string, maxBytes = MAX_CHUNK_BYTES): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim()
  if (normalized.length === 0) return []
  const sentences = normalized.match(/[^.!?\n]+[.!?]*[\s]*/g) ?? [normalized]
  const chunks: string[] = []
  let current = ''
  const encoder = new TextEncoder()
  for (const sentence of sentences) {
    const candidate = current ? `${current}${sentence}` : sentence
    if (encoder.encode(candidate).length > maxBytes && current) {
      chunks.push(current.trim())
      current = sentence
      continue
    }
    if (encoder.encode(candidate).length > maxBytes) {
      // Hard split very long sentences on word boundaries.
      let piece = ''
      for (const word of sentence.split(/(\s+)/)) {
        if (encoder.encode(piece + word).length > maxBytes && piece) {
          chunks.push(piece.trim())
          piece = word
        } else {
          piece += word
        }
      }
      current = piece
      continue
    }
    current = candidate
  }
  if (current.trim()) chunks.push(current.trim())
  return chunks
}

export function buildSSML(text: string, voice: Voice, prosody: Prosody = {}, style?: { name: string; degree?: number }): string {
  const inner = style
    ? `<mstts:express-as style="${escapeXml(style.name)}"${style.degree !== undefined ? ` styledegree="${style.degree}"` : ''}>${escapeXml(text)}</mstts:express-as>`
    : escapeXml(text)
  const rate = prosody.rate ?? 'default'
  const pitch = prosody.pitch ?? 'default'
  const volume = prosody.volume ?? 'default'
  return (
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${voice.locale}">` +
    `<voice name="${escapeXml(voice.name)}"><prosody rate="${rate}" pitch="${pitch}" volume="${volume}">${inner}</prosody></voice></speak>`
  )
}

function speechConfig(outputFormat: string): string {
  return JSON.stringify({
    context: {
      synthesis: {
        audio: {
          metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'true' },
          outputFormat,
        },
      },
    },
  })
}

function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '').replace('Z', 'Z')
}

function connectionId(): string {
  return createHash('md5').update(randomUUID()).digest('hex').toUpperCase()
}

export interface TtsClientOptions {
  endpoint?: string
  token?: string
  headers?: Record<string, string>
  /** WebSocket factory, primarily for tests. */
  createSocket?: (url: string, options: { headers: Record<string, string> }) => WebSocket
  timeoutMs?: number
  retries?: number
}

interface AudioFrame {
  path?: string
  contentType?: string
  data?: Uint8Array
}

function parseBinaryFrame(buffer: Uint8Array): AudioFrame {
  const separator = new Uint8Array([13, 10, 13, 10])
  let headerEnd = -1
  outer: for (let index = 0; index <= buffer.length - 4; index++) {
    for (let offset = 0; offset < 4; offset++) {
      if (buffer[index + offset] !== separator[offset]) continue outer
    }
    headerEnd = index
    break
  }
  if (headerEnd < 0) return {}
  const headerText = new TextDecoder().decode(buffer.subarray(0, headerEnd))
  const frame: AudioFrame = {}
  for (const line of headerText.split('\r\n')) {
    const match = /^([A-Za-z-]+):\s*(.*)$/.exec(line)
    if (!match) continue
    const key = match[1]!.toLowerCase()
    if (key === 'path') frame.path = match[2]!.trim()
    if (key === 'content-type') frame.contentType = match[2]!.trim()
  }
  frame.data = buffer.subarray(headerEnd + 4)
  return frame
}

function parseMetadata(payload: Uint8Array): WordBoundary[] {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(payload)) as { Metadata?: { Type: string; Data: { text: string; Offset: number; Duration: number } }[] }
    return (parsed.Metadata ?? [])
      .filter((entry) => entry.Type === 'WordBoundary')
      .map((entry) => ({ text: entry.Data.text, offset: entry.Data.Offset, duration: entry.Data.Duration }))
  } catch {
    return []
  }
}

export class EdgeTts extends EventEmitter {
  readonly metrics: TtsMetrics = { requests: 0, chunks: 0, bytes: 0, retries: 0, failures: 0, timeouts: 0 }

  constructor(private readonly options: TtsClientOptions = {}) {
    super()
  }

  private endpointURL(): string {
    const endpoint = this.options.endpoint ?? DEFAULT_ENDPOINT
    const separator = endpoint.includes('?') ? '&' : '?'
    return `${endpoint}${separator}TrustedClientToken=${this.options.token ?? DEFAULT_TOKEN}&ConnectionId=${connectionId()}`
  }

  private socket(): WebSocket {
    const url = this.endpointURL()
    const headers = {
      'User-Agent': 'Mozilla/5.0 (ZYRAXON Desktop)',
      Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
      ...this.options.headers,
    }
    if (this.options.createSocket) return this.options.createSocket(url, { headers })
    return createWebSocket(url, { headers } as never)
  }

  async synthesize(options: SynthesizeOptions): Promise<SynthesisResult> {
    const started = performance.now()
    const voice = resolveVoice({ voice: options.voice, locale: options.locale, gender: options.gender })
    const chunks = chunkText(options.text)
    if (chunks.length === 0) throw new TtsError('text is empty', 'empty-text')
    const format = options.outputFormat ?? OUTPUT_FORMAT
    const attempts = (options.retries ?? this.options.retries ?? 2) + 1
    const timeout = options.timeoutMs ?? this.options.timeoutMs ?? 20_000
    let lastError: unknown

    for (let attempt = 1; attempt <= attempts; attempt++) {
      this.metrics.requests++
      try {
        const result = await this.synthesizeOnce(chunks, voice, format, options, timeout)
        this.metrics.chunks += chunks.length
        this.metrics.bytes += result.audio.length
        return { ...result, voice, chunks: chunks.length, attempts: attempt, durationMs: performance.now() - started }
      } catch (error) {
        lastError = error
        this.metrics.failures++
        if (attempt < attempts) {
          this.metrics.retries++
          await new Promise((resolve) => setTimeout(resolve, Math.min(1000, 50 * 2 ** attempt)))
        }
      }
    }
    throw lastError instanceof TtsError ? lastError : new TtsError(String(lastError), 'synthesis-failed')
  }

  private synthesizeOnce(
    chunks: string[],
    voice: Voice,
    format: string,
    options: SynthesizeOptions,
    timeoutMs: number,
  ): Promise<{ audio: Uint8Array; format: string; boundaries: WordBoundary[] }> {
    return new Promise((resolve, reject) => {
      const socket = this.socket()
      const audio: Uint8Array[] = []
      const boundaries: WordBoundary[] = []
      let settled = false
      const finish = (error?: Error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        try {
          socket.close()
        } catch {
          // ignore close errors
        }
        if (error) reject(error)
        else resolve({ audio: concat(audio), format, boundaries })
      }
      const timer = setTimeout(() => {
        this.metrics.timeouts++
        finish(new TtsError('synthesis timed out', 'timeout'))
      }, timeoutMs)

      socket.on('open', () => {
        const config = `X-Timestamp:${timestamp()}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n${speechConfig(format)}`
        socket.send(config)
        for (const chunk of chunks) {
          const ssml = buildSSML(chunk, voice, options.prosody, options.style)
          socket.send(
            `X-RequestId:${connectionId()}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${timestamp()}Z\r\nPath:ssml\r\n\r\n${ssml}`,
          )
        }
      })
      socket.on('error', (event: unknown) => finish(new TtsError(`socket error: ${String(event)}`, 'socket')))
      socket.on('close', () => {
        if (!settled) finish(new TtsError('connection closed before audio completed', 'closed-early'))
      })
      socket.on('message', (raw: unknown, isBinary: boolean) => {
        if (!isBinary) {
          const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw as Uint8Array)
          if (text.includes('Path:turn.end')) finish()
          return
        }
        const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw as ArrayBuffer)
        const frame = parseBinaryFrame(bytes)
        if (frame.path === 'audio' && frame.data) {
          audio.push(frame.data)
          this.emit('audio', frame.data)
        } else if (frame.path === 'audio.metadata' && frame.data) {
          boundaries.push(...parseMetadata(frame.data))
        }
      })
    })
  }

  async synthesizeToFile(options: SynthesizeOptions, path: string): Promise<SynthesisResult> {
    const result = await this.synthesize(options)
    await Bun.write(path, result.audio)
    return result
  }
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const output = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    output.set(part, offset)
    offset += part.length
  }
  return output
}

export function createTts(options: TtsClientOptions = {}): EdgeTts {
  return new EdgeTts(options)
}
