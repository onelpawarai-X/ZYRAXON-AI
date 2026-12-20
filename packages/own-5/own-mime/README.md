# @zyraxon-ai/own-mime

Replaces [`mime`](https://npmjs.com/mime). MIME type ↔ extension mapping with a large built-in table,
custom definitions and per-instance isolation.

## Features

- ~180 built-in types covering web, code, archives, fonts, images, audio, video, 3D and documents.
- Extension → type and type → all extensions, with query strings, fragments and Windows paths stripped.
- `Mime` class for isolated databases, `define()` with `force` override, and fallback resolvers.
- Shared `mimeDb` (type → extensions) and `types` (extension → type) tables — reused by
  `@zyraxon-ai/own-mime-types` so the stack has one source of truth.
- Zero dependencies.

## Usage

```ts
import mime, { Mime, getType, getExtension } from "@zyraxon-ai/own-mime"

getType("app.min.js?v=1")     // "text/javascript"
getExtension("image/jpeg")    // "jpeg"

const custom = new Mime({ "application/x-zyraxon": ["zrx"] })
custom.getType("model.zrx")   // "application/x-zyraxon"
```

## API

| Export | Purpose |
|---|---|
| `getType(pathOrExtension)` | Extension lookup |
| `getExtension(type)` | First extension for a type |
| `getAllExtensions(type)` | Every extension for a type |
| `getAllTypes()` | Every known type |
| `defineType(type, extensions, force?)` | Extend the shared instance |
| `Mime` | Isolated database with `define`, `getType`, `getExtension`, `getAllExtensions` |
| `mimeDb`, `types` | Raw lookup tables |

## Notes

Lookups are case-insensitive and never touch the filesystem. Multi-dot names use the final extension
(`archive.tar.gz` → `gz`).
