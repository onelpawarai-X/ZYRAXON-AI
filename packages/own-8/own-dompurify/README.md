# @zyraxon-ai/own-dompurify

Replacement for [`dompurify`](https://www.npmjs.com/package/dompurify).

**HTML sanitizer.** Tree-based HTML sanitizer that never needs a browser DOM.

## Highlights

- Allowlists for HTML, SVG and MathML tags, per-tag attribute allowlists and global attributes.
- URI policy blocks `javascript:`, `vbscript:` and `data:` (including whitespace-padded schemes).
- CSS filtering drops `expression()`, `url(javascript:)`, `behavior` and `@import` from `style`.
- Hooks: `beforeSanitizeElements`, `afterSanitizeAttributes`, `uponSanitizeAttribute`, `afterSanitizeElements`.
- `safeHtml` tagged template, `sanitizeToText`, `isSafeUriValue`, `sanitizeStyle`, `parseHtml`, `decodeEntities`.
- Metrics for removed elements and attributes.

## Usage

```ts
import { sanitize, safeHtml, sanitizeToText } from "@zyraxon-ai/own-dompurify"

sanitize('<img src=x onerror="alert(1)">')  // '<img src="x">'
sanitize("<script>alert(1)</script>")       // ""
safeHtml`<p>${userInput}</p>`               // escaped interpolation
sanitizeToText("<p>hi <b>there</b></p>")    // "hi there"
```

## API

| Export | Purpose |
| --- | --- |
| `sanitize(dirty, config?)` | Sanitized HTML |
| `sanitizeToText(dirty)` | Text content only |
| `safeHtml` | Tagged template with escaping |
| `addHook` / `removeHook` / `setConfig` | Customisation |
| `SanitizerMetrics`, `metrics` | Instrumentation |

## Guarantees

- **Zero third-party runtime dependencies.** Only Bun/Node built-ins and `@zyraxon-ai/*` packages.
- **TypeScript-first.** `strict` mode, exported types for every public surface, standalone `tsc --noEmit` typecheck.
- **Tested against real code paths.** `bun test` exercises the implementation, not mocks.

```bash
bun test        # run the package suite
bun run typecheck
```
