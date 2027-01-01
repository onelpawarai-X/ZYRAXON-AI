// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import {
  CLOSED,
  CLOSING,
  CONNECTING,
  OPEN,
  READY_STATE,
  isWebSocketLike,
  type ClientOptions,
  type EventMap,
  type ServerOptions,
  type WebSocketLike,
} from '../src/index.ts'

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
type Assert<T extends true> = T

type _MessageListener = Assert<Equal<EventMap['message'], (data: Buffer, isBinary: boolean) => void>>
type _CloseListener = Assert<Equal<EventMap['close'], (code: number, reason: string) => void>>
type _OpenListener = Assert<Equal<EventMap['open'], () => void>>
type _ClientProtocols = Assert<Equal<ClientOptions['protocols'], string | string[] | undefined>>
type _ServerTracking = Assert<Equal<ServerOptions['clientTracking'], boolean | undefined>>

const listeners: Array<keyof EventMap> = ['open', 'message', 'ping', 'pong', 'close', 'error']
void (0 as unknown as _MessageListener)
void (0 as unknown as _CloseListener)
void (0 as unknown as _OpenListener)
void (0 as unknown as _ClientProtocols)
void (0 as unknown as _ServerTracking)

function fakeSocket(overrides: Partial<WebSocketLike> = {}): WebSocketLike {
  const socket: WebSocketLike = {
    readyState: OPEN,
    protocol: '',
    extensions: '',
    binaryType: 'nodebuffer',
    bufferedAmount: 0,
    send() {},
    ping() {},
    pong() {},
    close() {},
    terminate() {},
    on: () => socket,
    once: () => socket,
    off: () => socket,
    ...overrides,
  }
  return socket
}

describe('ready state constants', () => {
  test('match the WHATWG numeric values', () => {
    expect([CONNECTING, OPEN, CLOSING, CLOSED]).toEqual([0, 1, 2, 3])
    expect(READY_STATE).toEqual({ CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 })
  })

  test('every event name is declared', () => {
    expect(listeners).toHaveLength(6)
  })
})

describe('isWebSocketLike', () => {
  test('accepts a structurally complete socket', () => {
    expect(isWebSocketLike(fakeSocket())).toBe(true)
  })

  test('rejects primitives, null and incomplete objects', () => {
    expect(isWebSocketLike(null)).toBe(false)
    expect(isWebSocketLike('ws://x')).toBe(false)
    expect(isWebSocketLike({})).toBe(false)
    expect(isWebSocketLike({ send() {}, close() {} })).toBe(false)
  })

  test('rejects an object missing close', () => {
    const { close: _close, ...rest } = fakeSocket()
    void _close
    expect(isWebSocketLike(rest)).toBe(false)
  })
})
