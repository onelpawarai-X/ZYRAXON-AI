// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * MIME type database and extension mapping. Ships a large built-in table and
 * supports custom definitions, charsets and multi-extension types.
 */

const RAW = `
text/plain: txt text conf def list log in ini license
text/html: html htm shtml
text/css: css
text/csv: csv
text/markdown: md markdown mkd
text/calendar: ics
text/javascript: js mjs cjs
text/typescript: ts mts cts
text/xml: xml xsl xsd rng
text/yaml: yaml yml
text/rtf: rtf
text/tab-separated-values: tsv
text/vcard: vcf
text/vtt: vtt
text/cache-manifest: appcache
text/x-handlebars-template: hbs handlebars
text/x-scss: scss
text/x-sass: sass
text/x-less: less
text/x-stylus: styl
text/x-java-source: java
text/x-c: c h
text/x-c++src: cpp cxx cc hpp hxx hh
text/x-csharp: cs
text/x-go: go
text/x-rust: rs
text/x-kotlin: kt kts
text/x-swift: swift
text/x-lua: lua
text/x-r: r
text/x-tex: tex
text/x-diff: diff patch
text/x-vcalendar: vcs
text/x-component: htc
text/x-setext: etx
application/json: json map
application/ld+json: jsonld
application/manifest+json: webmanifest
application/x-ndjson: ndjson
application/xml: xml xsl xsd rng
application/xhtml+xml: xhtml xht
application/pdf: pdf
application/zip: zip
application/gzip: gz
application/x-tar: tar
application/x-7z-compressed: 7z
application/vnd.rar: rar
application/x-rar-compressed: rar
application/x-bzip2: bz2
application/x-xz: xz
application/x-lz4: lz4
application/zstd: zst
application/wasm: wasm
application/octet-stream: bin dms lrf mar so dist distz pkg bpk dump elc deploy obj o
application/x-msdownload: exe dll
application/msword: doc dot
application/vnd.openxmlformats-officedocument.wordprocessingml.document: docx
application/vnd.ms-excel: xls xlm xla xlc xlt xlw
application/vnd.openxmlformats-officedocument.spreadsheetml.sheet: xlsx
application/vnd.ms-powerpoint: ppt pot pps
application/vnd.openxmlformats-officedocument.presentationml.presentation: pptx
application/vnd.oasis.opendocument.text: odt
application/vnd.oasis.opendocument.spreadsheet: ods
application/vnd.oasis.opendocument.presentation: odp
application/epub+zip: epub
application/x-httpd-php: php
application/x-httpd-php-source: phps
application/x-sh: sh
application/x-csh: csh
application/x-perl: pl pm
application/x-python-code: pyc pyo
text/x-python: py
application/x-ruby: rb
application/java-archive: jar war ear
application/x-java-class: class
application/sql: sql
application/graphql: graphql
application/toml: toml
application/x-protobuf: proto
application/x-sqlite3: sqlite sqlite3 db
application/x-ipynb+json: ipynb
application/x-iso9660-image: iso
application/x-apple-diskimage: dmg
application/vnd.debian.binary-package: deb
application/x-rpm: rpm
application/vnd.android.package-archive: apk
application/vnd.ms-cab-compressed: cab
application/x-msi: msi
application/postscript: ai eps ps
application/vnd.adobe.photoshop: psd
application/vnd.apple.mpegurl: m3u8
application/x-mpegurl: m3u
application/dash+xml: mpd
application/x-x509-ca-cert: crt der
application/pkix-cert: cer
application/pkcs12: p12 pfx
application/pgp-signature: asc sig
application/pgp-encrypted: gpg
application/vnd.google-earth.kml+xml: kml
application/vnd.google-earth.kmz: kmz
application/x-chess-pgn: pgn
application/x-shockwave-flash: swf
application/vnd.ms-fontobject: eot
application/rtf: rtf
application/x-latex: latex
application/x-dvi: dvi
application/x-texinfo: texinfo texi
application/x-blender: blend
font/ttf: ttf
font/otf: otf
font/woff: woff
font/woff2: woff2
font/collection: ttc
image/jpeg: jpeg jpg jpe
image/png: png
image/gif: gif
image/webp: webp
image/avif: avif
image/svg+xml: svg svgz
image/bmp: bmp
image/tiff: tiff tif
image/vnd.microsoft.icon: ico
image/jxl: jxl
image/heic: heic
image/heif: heif
image/apng: apng
image/x-xbitmap: xbm
image/x-portable-bitmap: pbm
image/x-portable-graymap: pgm
image/x-portable-pixmap: ppm
audio/mpeg: mp3 mpga mp2 mp2a m2a m3a
audio/ogg: ogg oga
audio/wav: wav
audio/webm: weba
audio/aac: aac
audio/flac: flac
audio/midi: mid midi kar rmi
audio/mp4: m4a mp4a
audio/opus: opus
audio/x-ms-wma: wma
audio/x-aiff: aif aiff aifc
audio/basic: au snd
video/mp4: mp4 mp4v mpg4
video/webm: webm
video/ogg: ogv
video/quicktime: mov qt
video/x-msvideo: avi
video/x-matroska: mkv mk3d mka
video/mpeg: mpeg mpg mpe m1v m2v
video/3gpp: 3gp 3gpp
video/x-flv: flv
video/x-ms-wmv: wmv
video/mp2t: ts m2ts mts
model/gltf+json: gltf
model/gltf-binary: glb
model/obj: obj
model/stl: stl
model/vrml: wrl vrml
message/rfc822: eml mime
`

export interface MimeEntry {
  type: string
  extensions: string[]
}

/** `type -> extensions` for the built-in database. */
export const mimeDb: Record<string, string[]> = {}
/** `extension -> type` for the built-in database. */
export const types: Record<string, string> = {}

for (const line of RAW.split("\n")) {
  const trimmed = line.trim()
  if (!trimmed) continue
  const separator = trimmed.indexOf(":")
  if (separator === -1) continue
  const type = trimmed.slice(0, separator).trim()
  const extensions = trimmed.slice(separator + 1).trim().split(/\s+/).filter(Boolean)
  mimeDb[type] = extensions
  for (const extension of extensions) if (!types[extension]) types[extension] = type
}

function normalizeExtension(input: string): string | null {
  const value = input.split("?")[0]!.split("#")[0]!.trim()
  if (!value) return null
  const slash = Math.max(value.lastIndexOf("/"), value.lastIndexOf("\\"))
  const base = slash === -1 ? value : value.slice(slash + 1)
  const dot = base.lastIndexOf(".")
  const extension = dot === -1 ? base : base.slice(dot + 1)
  return extension ? extension.toLowerCase() : null
}

function normalizeType(input: string): string {
  return input.split(";")[0]!.trim().toLowerCase()
}

export type MimeDefinition = Record<string, string | string[]>

export class Mime {
  private readonly extensionMap = new Map<string, string>()
  private readonly typeMap = new Map<string, string[]>()
  private fallback?: (extension: string) => string | null | undefined

  constructor(definitions?: MimeDefinition, fallback?: (extension: string) => string | null | undefined) {
    if (definitions) this.define(definitions)
    this.fallback = fallback
  }

  /** Registers extension → type mappings. Existing entries win unless `force`. */
  define(definitions: MimeDefinition, force = false): this {
    for (const [type, value] of Object.entries(definitions)) {
      const extensions = (Array.isArray(value) ? value : [value]).map((extension) => extension.replace(/^\./, "").toLowerCase())
      if (force) this.typeMap.set(type.toLowerCase(), extensions)
      else if (!this.typeMap.has(type.toLowerCase())) this.typeMap.set(type.toLowerCase(), extensions)
      for (const extension of extensions) {
        if (force || !this.extensionMap.has(extension)) this.extensionMap.set(extension, type.toLowerCase())
      }
    }
    return this
  }

  getType(pathOrExtension: string): string | null {
    const extension = normalizeExtension(pathOrExtension)
    if (!extension) return null
    return this.extensionMap.get(extension) ?? this.fallback?.(extension) ?? null
  }

  getExtension(type: string): string | null {
    const extensions = this.typeMap.get(normalizeType(type))
    return extensions?.[0] ?? null
  }

  getAllExtensions(type: string): string[] | null {
    return this.typeMap.get(normalizeType(type)) ?? null
  }

  /** Every known type (built-ins plus custom definitions). */
  getAllTypes(): string[] {
    return [...this.typeMap.keys()]
  }
}

const defaultMime = new Mime(mimeDb)

export function getType(pathOrExtension: string): string | null {
  return defaultMime.getType(pathOrExtension)
}

export function getExtension(type: string): string | null {
  return defaultMime.getExtension(type)
}

export function getAllExtensions(type: string): string[] | null {
  return defaultMime.getAllExtensions(type)
}

export function getAllTypes(): string[] {
  return defaultMime.getAllTypes()
}

/** Adds custom definitions to the shared instance. */
export function defineType(type: string, extensions: string | string[], force = false): void {
  defaultMime.define({ [type]: extensions }, force)
}

export interface MimeApi {
  getType: typeof getType
  getExtension: typeof getExtension
  getAllExtensions: typeof getAllExtensions
  getAllTypes: typeof getAllTypes
  defineType: typeof defineType
  Mime: typeof Mime
  mimeDb: typeof mimeDb
  types: typeof types
  default: Mime
}

const mime = {
  getType,
  getExtension,
  getAllExtensions,
  getAllTypes,
  defineType,
  Mime,
  mimeDb,
  types,
  default: defaultMime,
} satisfies MimeApi

export { mime }
export default mime
