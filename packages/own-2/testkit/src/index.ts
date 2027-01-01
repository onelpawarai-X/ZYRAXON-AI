// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * Test utilities shared by the `own-2` packages.
 *
 * Everything here is runtime agnostic: the same suite must pass under
 * `bun test` and under `node --test` (with the `bun:test` shim).
 */
export { AssertionError, expect, type AsymmetricExpect, type AsyncMatchers, type Matchers } from "./expect.ts"
export { asymmetric, deepEqual, format, isAsymmetric, type AsymmetricMatcher } from "./equal.ts"
export {
  freePort,
  jsonResponse,
  mockApi,
  sseResponse,
  startTestServer,
  waitForPort,
  type RecordedRequest,
  type TestHandler,
  type MockApi,
  type TestServer,
  type TestServerOptions,
} from "./http.ts"
export {
  makeTempDir,
  readFile,
  runProcess,
  runtimePath,
  sleep,
  waitFor,
  writeFile,
  type ProcessOptions,
  type ProcessResult,
} from "./process.ts"
