// Copyright (c) 2026 onelpawarai. All rights reserved.

export { Browser, type BrowserOptions, type LaunchBrowserOptions } from "./browser"
export { BrowserContext, type ContextOptions } from "./context"
export {
  Page,
  Locator,
  ElementHandle,
  modifiersToBits,
  parseKey,
  type ActionOptions,
  type ApiResponse,
  type ClickOptions,
  type ConsoleMessage,
  type DialogInfo,
  type ElementDescriptor,
  type GotoOptions,
  type LoadState,
  type Modifier,
  type MouseButton,
  type PageHost,
  type ResolveResult,
  type ScreenshotOptions,
  type TypeOptions,
  type WaitUntil,
} from "./page"
export { NetworkManager, Route, assertOkResponse, type NetworkRequestRecord, type NetworkResponseInfo, type RouteHandler } from "./network"
export { ArtifactStore, Timeline, type ArtifactEntry, type ArtifactIndex, type ArtifactKind, type TimelineStep } from "./artifacts"
export { Tracer, type TraceResult, type TracingOptions } from "./tracing"
export { parseSelector, parseSegment, roleSelector, testIdSelector, textSelector, type ParsedSelector, type SelectorStep, type SelectorStrategy } from "./selectors"
export { ENGINE_SOURCE, ENGINE_GLOBAL, ENGINE_VERSION } from "./injected"
export {
  BrowserError,
  BrowserSandbox,
  Metrics,
  UrlPolicy,
  type BrowserSandboxOptions,
  type LaunchOptions,
  type UrlPolicyOptions,
} from "@zyraxon-ai/own-browser-core"
