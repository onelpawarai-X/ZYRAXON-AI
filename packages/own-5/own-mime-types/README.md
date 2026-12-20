# @zyraxon-ai/own-mime-types

Replaces [`mime-types`](https://npmjs.com/mime-types). MIME lookup plus charsets, compressibility and
`Content-Type` / `Content-Disposition` header builders.

## Features

- `lookup`, `extension`, `charset` and `contentType` with the original `false`-on-miss contract, plus a
  throwing `lookupOrFail`.
- Charset inference for `text/*`, JSON (`+json`), XML (`+xml`) and SVG; compressibility for text, fonts,
  JSON, XML and script-like types.
- RFC 6266 `contentDisposition` with quoted ASCII fallback and RFC 5987 `filename*` for non-ASCII names.
- Shares the `@zyraxon-ai/own-mime` table — one source of truth for the whole stack.
- `db`, `types` and `extensions` tables exported for tooling.

## Usage

```ts
import { lookup, contentType, contentDisposition } from "@zyraxon-ai/own-mime-types"

lookup("app.js")                                  // "text/javascript"
contentType("index.html")                         // "text/html; charset=utf-8"
contentDisposition("résumé.pdf")                  // attachment; filename="résumé.pdf"; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf
```

## API

| Export | Purpose |
|---|---|
| `lookup(path)` / `lookupOrFail(path)` | MIME type for a path or extension |
| `extension(type)` | First extension |
| `charset(type)` | Charset or `false` |
| `compressible(type)` | Compression hint |
| `contentType(path)` | `Content-Type` value |
| `contentDisposition(filename, opts)` | `Content-Disposition` value |
| `db`, `types`, `extensions` | Raw tables |

## Notes

`charset()` returns `false` for binary types, matching `mime-types`. `contentDisposition` strips
directories from the filename and always escapes embedded quotes and backslashes.
