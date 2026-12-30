// Copyright (c) 2026 onelpawarai. All rights reserved.

export { BrowserError, isRetryableError, type BrowserErrorCode, type BrowserErrorOptions } from "./errors"
export { Emitter, type EventMap, type Listener } from "./events"
export { Metrics, type MetricsSnapshot, type HistogramSnapshot, type Labels } from "./metrics"
export { backoffDelay, poll, retry, sleep, type PollOptions, type RetryOptions } from "./retry"
export {
  WebSocketClient,
  encodeFrame,
  readFrame,
  websocketAccept,
  type WebSocketClientOptions,
  type WebSocketCloseEvent,
  type WebSocketMessageEvent,
  type WebSocketState,
} from "./ws"
export { PipeTransport, WebSocketTransport, type Transport, type TransportCloseInfo } from "./transport"
export { CdpClient, CdpSession, type CdpCallOptions, type CdpClientOptions, type CdpEvent } from "./cdp"
export {
  chromiumArgs,
  findChromiumExecutable,
  launchChromium,
  type DebugTransport,
  type LaunchOptions,
  type LaunchedBrowser,
} from "./launcher"
export {
  BrowserSandbox,
  UrlPolicy,
  isPrivateAddress,
  type BrowserSandboxOptions,
  type UrlDecision,
  type UrlPattern,
  type UrlPolicyOptions,
} from "./sandbox"

import { CdpClient, type CdpClientOptions } from "./cdp"
import { launchChromium, type LaunchOptions, type LaunchedBrowser } from "./launcher"

export interface ConnectedBrowser {
  cdp: CdpClient
  close(): Promise<void>
}

/** Connects to an already running browser over CDP, or launches a new one. */
export async function connectBrowser(options: { wsEndpoint?: string; launch?: LaunchOptions; cdp?: CdpClientOptions } = {}): Promise<ConnectedBrowser & { launched?: LaunchedBrowser }> {
  if (options.wsEndpoint) {
    const cdp = await CdpClient.connect(options.wsEndpoint, options.cdp)
    return { cdp, close: () => cdp.close() }
  }
  const launched = await launchChromium(options.launch)
  return { cdp: launched.cdp, close: launched.close, launched }
}
