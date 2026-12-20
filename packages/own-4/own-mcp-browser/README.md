# @zyraxon-ai/own-mcp-browser

Model Context Protocol server that exposes browser automation as tools —
the self-owned replacement for `@playwright/mcp`.

## Usage

```bash
# stdio transport (newline-delimited JSON-RPC 2.0)
bun packages/own-4/own-mcp-browser/src/cli.ts --allowed-origins "https://example.com"
```

```ts
import { createBrowserServer, serve, StdioTransport } from "@zyraxon-ai/own-mcp-browser"

const server = createBrowserServer({ allowedOrigins: ["https://example.com"], readOnly: false })
await serve(new StdioTransport(), { allowedOrigins: ["https://example.com"] })
```

## Tools (26)

`browser_navigate`, `browser_navigate_back`, `browser_navigate_forward`,
`browser_reload`, `browser_snapshot`, `browser_click`, `browser_type`,
`browser_fill_form`, `browser_press_key`, `browser_hover`,
`browser_select_option`, `browser_take_screenshot`, `browser_evaluate`,
`browser_console_messages`, `browser_network_requests`,
`browser_network_request`, `browser_tabs`, `browser_resize`, `browser_wait_for`,
`browser_file_upload`, `browser_drag`, `browser_handle_dialog`,
`browser_storage_state`, `browser_route`, `browser_trace`, `browser_metrics`,
`browser_close`.

## Protocol

* JSON-RPC 2.0 with `initialize`/`initialized` negotiation, `ping`,
  `tools/list`, `tools/call`, `notifications/cancelled`.
* Every tool input is validated against a JSON Schema subset before execution
  (`assertValid`), producing structured `isError` results instead of crashes.
* `readOnly` mode rejects mutating tools; origin allow-lists are enforced by
  `BrowserSandbox`; request cancellation aborts in-flight work.
* Errors map `BrowserError.code` → stable JSON-RPC error codes.

## Design notes

* `BrowserController` owns the browser/page lifecycle and snapshot rendering,
  so tool handlers stay declarative and testable.
* Transports are pluggable (`StdioTransport`, `MemoryTransport`), which is how
  the end-to-end test drives a full session without a subprocess.

## Tests

`bun test` — protocol negotiation, malformed frames, schema validation,
read-only and allow-list enforcement, cancellation, plus a full stdio session
(`initialize` → `tools/list` → `tools/call` → screenshot).
