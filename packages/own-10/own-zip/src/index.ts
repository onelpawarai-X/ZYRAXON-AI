// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * ZIP archive reader and writer.
 *
 * Replaces `@zip.js/zip.js` for the desktop packaging pipeline:
 * store/deflate compression, ZIP64, data descriptors, CRC verification,
 * traditional PKWARE (ZipCrypto) and WinZip AES-256 encryption.
 */
import { createCipheriv, createDecipheriv, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto'
import { deflateRawSync, inflateRawSync } from 'node:zlib'

const LOCAL_SIG = 0x04034b50
const CENTRAL_SIG = 0x02014b50
const EOCD_SIG = 0x06054b50
const ZIP64_EOCD_SIG = 0x06064b50
const ZIP64_LOCATOR_SIG = 0x07064b50

const FLAG_ENCRYPTED = 0x0001
const FLAG_DATA_DESCRIPTOR = 0x0008
const FLAG_UTF8 = 0x0800

const METHOD_STORE = 0
const METHOD_DEFLATE = 8
const METHOD_AES = 99

const AES_EXTRA_ID = 0x9901
const ZIP64_EXTRA_ID = 0x0001

export type CompressionMethod = 'store' | 'deflate'
export type EncryptionKind = 'none' | 'zipcrypto' | 'aes'

export interface ZipEntryMeta {
  name: string
  size: number
  compressedSize: number
  crc32: number
  method: CompressionMethod
  encryption: EncryptionKind
  mtime: Date
  isDirectory: boolean
  comment: string
  flags: number
  localHeaderOffset: number
}

export interface ZipWriteEntry {
  name: string
  data: Uint8Array | string
  method?: CompressionMethod
  level?: number
  password?: string
  /** `aes` uses WinZip AE-2 with AES-256; `zipcrypto` uses the legacy cipher. */
  encryption?: Exclude<EncryptionKind, 'none'>
  mtime?: Date
  comment?: string
  /** Mark the entry executable (mode 0755 instead of 0644). */
  executable?: boolean
}

export interface ZipWriterOptions {
  /** Force ZIP64 structures even when the archive is small. */
  forceZip64?: boolean
  /** Archive-level comment stored in the EOCD record. */
  comment?: string
}

export interface ZipReaderOptions {
  /** Reject entries whose CRC does not match the stored value (default true). */
  verifyCrc?: boolean
}

export interface ZipMetrics {
  entriesWritten: number
  bytesWritten: number
  entriesRead: number
  bytesRead: number
  crcFailures: number
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let value = i
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    table[i] = value >>> 0
  }
  return table
})()

export function crc32(data: Uint8Array, seed = 0): number {
  let crc = (seed ^ 0xffffffff) >>> 0
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function toBytes(data: Uint8Array | string): Uint8Array {
  return typeof data === 'string' ? new TextEncoder().encode(data) : data
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.max(1980, date.getFullYear())
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  }
}

function fromDosDateTime(time: number, date: number): Date {
  const year = 1980 + ((date >> 9) & 0x7f)
  const month = ((date >> 5) & 0x0f) - 1
  const day = date & 0x1f
  const hours = (time >> 11) & 0x1f
  const minutes = (time >> 5) & 0x3f
  const seconds = (time & 0x1f) * 2
  return new Date(year, month, day, hours, minutes, seconds)
}

/** Traditional PKWARE stream cipher (used by legacy ZIP tools). */
class ZipCrypto {
  private key0 = 0x12345678
  private key1 = 0x23456789
  private key2 = 0x34567890

  constructor(password: string) {
    for (const byte of new TextEncoder().encode(password)) this.update(byte)
  }

  private crcUpdate(crc: number, byte: number): number {
    return (CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)) >>> 0
  }

  private update(byte: number): void {
    this.key0 = this.crcUpdate(this.key0, byte)
    this.key1 = (this.key1 + (this.key0 & 0xff)) >>> 0
    this.key1 = (Math.imul(this.key1, 134775813) + 1) >>> 0
    this.key2 = this.crcUpdate(this.key2, this.key1 >>> 24)
  }

  private streamByte(): number {
    const temp = (this.key2 | 2) >>> 0
    return ((temp * (temp ^ 1)) >>> 8) & 0xff
  }

  encrypt(data: Uint8Array): Uint8Array {
    const out = new Uint8Array(data.length)
    for (let i = 0; i < data.length; i++) {
      const value = data[i]!
      out[i] = value ^ this.streamByte()
      this.update(value)
    }
    return out
  }

  decrypt(data: Uint8Array): Uint8Array {
    const out = new Uint8Array(data.length)
    for (let i = 0; i < data.length; i++) {
      const value = data[i]! ^ this.streamByte()
      out[i] = value
      this.update(value)
    }
    return out
  }
}

function aesKeys(password: string, salt: Uint8Array, strength: 1 | 2 | 3) {
  const keyLength = strength === 1 ? 16 : strength === 2 ? 24 : 32
  const derived = pbkdf2Sync(password, salt, 1000, keyLength * 2 + 2, 'sha1')
  return {
    key: derived.subarray(0, keyLength),
    macKey: derived.subarray(keyLength, keyLength * 2),
    verification: derived.subarray(keyLength * 2, keyLength * 2 + 2),
  }
}

function aesCtr(key: Uint8Array, encrypt: boolean): (data: Uint8Array) => Uint8Array {
  const counter = Buffer.alloc(16)
  counter.writeBigUInt64LE(1n, 0)
  const cipher = encrypt
    ? createCipheriv(`aes-${key.length * 8}-ctr`, key, counter)
    : createDecipheriv(`aes-${key.length * 8}-ctr`, key, counter)
  return (data) => new Uint8Array(Buffer.concat([cipher.update(data), cipher.final()]))
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

export class ZipWriter {
  private readonly entries: { input: ZipWriteEntry; meta: ZipEntryMeta; record?: Uint8Array }[] = []
  readonly metrics: ZipMetrics = { entriesWritten: 0, bytesWritten: 0, entriesRead: 0, bytesRead: 0, crcFailures: 0 }

  constructor(private readonly options: ZipWriterOptions = {}) {}

  add(entry: ZipWriteEntry): this {
    const name = entry.name.replace(/\\/g, '/')
    if (!name) throw new Error('zip: entry name is required')
    if (name.startsWith('/') || name.split('/').includes('..')) throw new Error(`zip: unsafe entry name ${name}`)
    this.entries.push({
      input: entry,
      meta: {
        name,
        size: 0,
        compressedSize: 0,
        crc32: 0,
        method: entry.method ?? 'deflate',
        encryption: entry.password ? (entry.encryption ?? 'aes') : 'none',
        mtime: entry.mtime ?? new Date(),
        isDirectory: name.endsWith('/'),
        comment: entry.comment ?? '',
        flags: 0,
        localHeaderOffset: 0,
      },
    })
    return this
  }

  addDirectory(name: string, mtime?: Date): this {
    const dir = name.endsWith('/') ? name : `${name}/`
    return this.add({ name: dir, data: new Uint8Array(0), method: 'store', mtime })
  }

  get entryCount(): number {
    return this.entries.length
  }

  build(): Uint8Array {
    const localParts: Uint8Array[] = []
    const centralParts: Uint8Array[] = []
    let offset = 0
    for (const entry of this.entries) {
      entry.meta.localHeaderOffset = offset
      const record = this.buildEntry(entry, offset)
      offset += record.local.length
      localParts.push(record.local)
      centralParts.push(record.central)
    }
    const centralDirectory = concat(centralParts)
    const needsZip64 =
      this.options.forceZip64 === true ||
      this.entries.length > 0xffff ||
      offset > 0xffffffff ||
      centralDirectory.length > 0xffffffff ||
      this.entries.some((entry) => entry.meta.size > 0xffffffff || entry.meta.compressedSize > 0xffffffff)

    const trailer: Uint8Array[] = []
    if (needsZip64) {
      const zip64 = new Uint8Array(56)
      const view = new DataView(zip64.buffer)
      view.setUint32(0, ZIP64_EOCD_SIG, true)
      view.setBigUint64(4, 44n, true)
      view.setUint16(12, 45, true)
      view.setUint16(14, 45, true)
      view.setUint32(16, 0, true)
      view.setUint32(20, 0, true)
      view.setBigUint64(24, BigInt(this.entries.length), true)
      view.setBigUint64(32, BigInt(this.entries.length), true)
      view.setBigUint64(40, BigInt(centralDirectory.length), true)
      view.setBigUint64(48, BigInt(offset), true)
      trailer.push(zip64)
      const locator = new Uint8Array(20)
      const locatorView = new DataView(locator.buffer)
      locatorView.setUint32(0, ZIP64_LOCATOR_SIG, true)
      locatorView.setUint32(4, 0, true)
      locatorView.setBigUint64(8, BigInt(offset + centralDirectory.length), true)
      locatorView.setUint32(16, 1, true)
      trailer.push(locator)
    }
    const comment = new TextEncoder().encode(this.options.comment ?? '')
    const eocd = new Uint8Array(22 + comment.length)
    const view = new DataView(eocd.buffer)
    view.setUint32(0, EOCD_SIG, true)
    view.setUint16(4, 0, true)
    view.setUint16(6, 0, true)
    view.setUint16(8, Math.min(this.entries.length, 0xffff), true)
    view.setUint16(10, Math.min(this.entries.length, 0xffff), true)
    view.setUint32(12, Math.min(centralDirectory.length, 0xffffffff), true)
    view.setUint32(16, Math.min(offset, 0xffffffff), true)
    view.setUint16(20, comment.length, true)
    eocd.set(comment, 22)
    trailer.push(eocd)

    const archive = concat([...localParts, centralDirectory, ...trailer])
    this.metrics.entriesWritten = this.entries.length
    this.metrics.bytesWritten = archive.length
    return archive
  }

  private buildEntry(
    entry: { input: ZipWriteEntry; meta: ZipEntryMeta },
    localHeaderOffset: number,
  ): { local: Uint8Array; central: Uint8Array } {
    const { input, meta } = entry
    const raw = toBytes(input.data)
    const crc = crc32(raw)
    const method = meta.isDirectory ? 'store' : meta.method
    let payload = raw
    let compressedSize = raw.length
    if (method === 'deflate' && raw.length > 0) {
      const deflated = new Uint8Array(deflateRawSync(raw, { level: input.level ?? 6 }))
      if (deflated.length < raw.length) {
        payload = deflated
        compressedSize = deflated.length
      } else {
        meta.method = 'store'
      }
    }
    meta.crc32 = crc
    meta.size = raw.length
    let flags = FLAG_UTF8
    let aesExtra: Uint8Array | undefined
    let actualMethod = meta.method === 'deflate' ? METHOD_DEFLATE : METHOD_STORE

    if (input.password) {
      flags |= FLAG_ENCRYPTED
      const passwordBytes = new TextEncoder().encode(input.password)
      if (meta.encryption === 'aes') {
        const salt = new Uint8Array(randomBytes(16))
        const keys = aesKeys(input.password, salt, 3)
        const ciphertext = aesCtr(keys.key, true)(payload)
        const mac = createHmac('sha1', keys.macKey).update(ciphertext).digest().subarray(0, 10)
        payload = concat([salt, keys.verification, ciphertext, new Uint8Array(mac)])
        compressedSize = payload.length
        aesExtra = new Uint8Array(11)
        const extraView = new DataView(aesExtra.buffer)
        extraView.setUint16(0, AES_EXTRA_ID, true)
        extraView.setUint16(2, 7, true)
        extraView.setUint16(4, 2, true)
        aesExtra.set(new TextEncoder().encode('AE'), 6)
        aesExtra[8] = 3
        extraView.setUint16(9, actualMethod, true)
        meta.method = 'deflate'
        meta.crc32 = 0
        actualMethod = METHOD_AES
      } else {
        if (passwordBytes.length === 0) throw new Error('zip: password must not be empty')
        const cipher = new ZipCrypto(input.password)
        const header = new Uint8Array(12)
        header.set(randomBytes(11), 0)
        header[11] = (crc >>> 24) & 0xff
        payload = cipher.encrypt(concat([header, payload]))
        compressedSize = payload.length
      }
    }

    const nameBytes = new TextEncoder().encode(meta.name)
    const commentBytes = new TextEncoder().encode(meta.comment)
    const zip64Needed = this.options.forceZip64 === true || compressedSize > 0xffffffff || raw.length > 0xffffffff
    const localExtra = zip64Needed
      ? (() => {
          const extra = new Uint8Array(20)
          const extraView = new DataView(extra.buffer)
          extraView.setUint16(0, ZIP64_EXTRA_ID, true)
          extraView.setUint16(2, 16, true)
          extraView.setBigUint64(4, BigInt(raw.length), true)
          extraView.setBigUint64(12, BigInt(compressedSize), true)
          return extra
        })()
      : new Uint8Array(0)

    const local = new Uint8Array(30 + nameBytes.length + localExtra.length + payload.length)
    const localView = new DataView(local.buffer)
    const { time, date } = dosDateTime(meta.mtime)
    localView.setUint32(0, LOCAL_SIG, true)
    localView.setUint16(4, zip64Needed ? 45 : 20, true)
    localView.setUint16(6, flags, true)
    localView.setUint16(8, actualMethod, true)
    localView.setUint16(10, time, true)
    localView.setUint16(12, date, true)
    localView.setUint32(14, meta.encryption === 'aes' ? 0 : meta.crc32, true)
    localView.setUint32(18, zip64Needed ? 0xffffffff : compressedSize, true)
    localView.setUint32(22, zip64Needed ? 0xffffffff : raw.length, true)
    localView.setUint16(26, nameBytes.length, true)
    localView.setUint16(28, localExtra.length, true)
    local.set(nameBytes, 30)
    local.set(localExtra, 30 + nameBytes.length)
    local.set(payload, 30 + nameBytes.length + localExtra.length)

    const centralExtra: number[] = []
    const push16 = (value: number) => centralExtra.push(value & 0xff, (value >> 8) & 0xff)
    const push64 = (value: number) => {
      for (let i = 0; i < 8; i++) centralExtra.push(Math.floor(value / 2 ** (8 * i)) & 0xff)
    }
    if (zip64Needed) {
      push16(ZIP64_EXTRA_ID)
      push16(24)
      push64(raw.length)
      push64(compressedSize)
      push64(localHeaderOffset)
    }
    if (aesExtra) {
      push16(AES_EXTRA_ID)
      push16(7)
      centralExtra.push(...aesExtra.subarray(4))
    }

    const mode = meta.isDirectory ? 0o40755 : input.executable ? 0o100755 : 0o100644
    const externalAttrs = (mode << 16) >>> 0 | (meta.isDirectory ? 0x10 : 0)
    const central = new Uint8Array(46 + nameBytes.length + centralExtra.length + commentBytes.length)
    const centralView = new DataView(central.buffer)
    centralView.setUint32(0, CENTRAL_SIG, true)
    centralView.setUint16(4, 0x031e, true)
    centralView.setUint16(6, zip64Needed ? 45 : 20, true)
    centralView.setUint16(8, flags, true)
    centralView.setUint16(10, actualMethod, true)
    centralView.setUint16(12, time, true)
    centralView.setUint16(14, date, true)
    centralView.setUint32(16, meta.encryption === 'aes' ? 0 : meta.crc32, true)
    centralView.setUint32(20, zip64Needed ? 0xffffffff : compressedSize, true)
    centralView.setUint32(24, zip64Needed ? 0xffffffff : raw.length, true)
    centralView.setUint16(28, nameBytes.length, true)
    centralView.setUint16(30, centralExtra.length, true)
    centralView.setUint16(32, commentBytes.length, true)
    centralView.setUint16(34, 0, true)
    centralView.setUint16(36, 0, true)
    centralView.setUint32(38, externalAttrs, true)
    centralView.setUint32(42, zip64Needed ? 0xffffffff : localHeaderOffset, true)
    central.set(nameBytes, 46)
    central.set(new Uint8Array(centralExtra), 46 + nameBytes.length)
    central.set(commentBytes, 46 + nameBytes.length + centralExtra.length)
    return { local, central }
  }
}

export class ZipReader {
  readonly entries: ZipEntryMeta[] = []
  readonly metrics: ZipMetrics = { entriesWritten: 0, bytesWritten: 0, entriesRead: 0, bytesRead: 0, crcFailures: 0 }
  readonly comment: string

  private constructor(
    private readonly data: Uint8Array,
    private readonly options: ZipReaderOptions,
  ) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
    const eocdOffset = this.findEocd(view)
    let count = view.getUint16(eocdOffset + 10, true)
    let centralSize = view.getUint32(eocdOffset + 12, true)
    let centralOffset = view.getUint32(eocdOffset + 16, true)
    const commentLength = view.getUint16(eocdOffset + 20, true)
    this.comment = new TextDecoder().decode(data.subarray(eocdOffset + 22, eocdOffset + 22 + commentLength))

    if (count === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) {
      const locatorOffset = eocdOffset - 20
      if (locatorOffset >= 0 && view.getUint32(locatorOffset, true) === ZIP64_LOCATOR_SIG) {
        const zip64Offset = Number(view.getBigUint64(locatorOffset + 8, true))
        if (view.getUint32(zip64Offset, true) === ZIP64_EOCD_SIG) {
          count = Number(view.getBigUint64(zip64Offset + 32, true))
          centralSize = Number(view.getBigUint64(zip64Offset + 40, true))
          centralOffset = Number(view.getBigUint64(zip64Offset + 48, true))
        }
      }
    }

    let offset = centralOffset
    for (let index = 0; index < count; index++) {
      if (view.getUint32(offset, true) !== CENTRAL_SIG) throw new Error(`zip: bad central directory at ${offset}`)
      const flags = view.getUint16(offset + 8, true)
      let method = view.getUint16(offset + 10, true)
      const time = view.getUint16(offset + 12, true)
      const date = view.getUint16(offset + 14, true)
      const crc = view.getUint32(offset + 16, true)
      let compressedSize = view.getUint32(offset + 20, true)
      let size = view.getUint32(offset + 24, true)
      const nameLength = view.getUint16(offset + 28, true)
      const extraLength = view.getUint16(offset + 30, true)
      const entryCommentLength = view.getUint16(offset + 32, true)
      let localHeaderOffset = view.getUint32(offset + 42, true)
      const name = new TextDecoder(flags & FLAG_UTF8 ? 'utf-8' : 'utf-8').decode(
        data.subarray(offset + 46, offset + 46 + nameLength),
      )
      const extra = data.subarray(offset + 46 + nameLength, offset + 46 + nameLength + extraLength)
      const extraView = new DataView(extra.buffer, extra.byteOffset, extra.byteLength)
      let encryption: EncryptionKind = flags & FLAG_ENCRYPTED ? 'zipcrypto' : 'none'
      let actualMethod = method
      for (let cursor = 0; cursor + 4 <= extra.length; ) {
        const id = extraView.getUint16(cursor, true)
        const length = extraView.getUint16(cursor + 2, true)
        if (id === ZIP64_EXTRA_ID) {
          let fieldOffset = cursor + 4
          if (size === 0xffffffff) {
            size = Number(extraView.getBigUint64(fieldOffset, true))
            fieldOffset += 8
          }
          if (compressedSize === 0xffffffff) {
            compressedSize = Number(extraView.getBigUint64(fieldOffset, true))
            fieldOffset += 8
          }
          if (localHeaderOffset === 0xffffffff) localHeaderOffset = Number(extraView.getBigUint64(fieldOffset, true))
        }
        if (id === AES_EXTRA_ID) {
          encryption = 'aes'
          actualMethod = extraView.getUint16(cursor + 9, true)
        }
        cursor += 4 + length
      }
      const comment = new TextDecoder().decode(data.subarray(offset + 46 + nameLength + extraLength, offset + 46 + nameLength + extraLength + entryCommentLength))
      this.entries.push({
        name,
        size,
        compressedSize,
        crc32: crc,
        method: actualMethod === METHOD_DEFLATE ? 'deflate' : 'store',
        encryption,
        mtime: fromDosDateTime(time, date),
        isDirectory: name.endsWith('/'),
        comment,
        flags,
        localHeaderOffset,
      })
      void method
      method = actualMethod
      offset += 46 + nameLength + extraLength + entryCommentLength
    }
    void centralSize
  }

  private findEocd(view: DataView): number {
    const minimum = Math.max(0, view.byteLength - 0xffff - 22)
    for (let offset = view.byteLength - 22; offset >= minimum; offset--) {
      if (view.getUint32(offset, true) === EOCD_SIG) return offset
    }
    throw new Error('zip: end of central directory not found')
  }

  static open(data: Uint8Array, options: ZipReaderOptions = {}): ZipReader {
    return new ZipReader(data, options)
  }

  has(name: string): boolean {
    return this.entries.some((entry) => entry.name === name)
  }

  meta(name: string): ZipEntryMeta | undefined {
    return this.entries.find((entry) => entry.name === name)
  }

  read(name: string, password?: string): Uint8Array {
    const entry = this.meta(name)
    if (!entry) throw new Error(`zip: entry not found: ${name}`)
    if (entry.isDirectory) return new Uint8Array(0)
    const view = new DataView(this.data.buffer, this.data.byteOffset, this.data.byteLength)
    const local = entry.localHeaderOffset
    if (view.getUint32(local, true) !== LOCAL_SIG) throw new Error(`zip: bad local header for ${name}`)
    const nameLength = view.getUint16(local + 26, true)
    const extraLength = view.getUint16(local + 28, true)
    const start = local + 30 + nameLength + extraLength
    let payload = this.data.subarray(start, start + entry.compressedSize)
    const verify = this.options.verifyCrc !== false

    if (entry.encryption !== 'none') {
      if (!password) throw new Error(`zip: entry ${name} is encrypted`)
      if (entry.encryption === 'zipcrypto') {
        const cipher = new ZipCrypto(password)
        const decrypted = cipher.decrypt(payload)
        const expected = (entry.crc32 >>> 24) & 0xff
        if (decrypted[11] !== expected && !(entry.flags & FLAG_DATA_DESCRIPTOR)) {
          throw new Error(`zip: incorrect password for ${name}`)
        }
        payload = decrypted.subarray(12)
      } else {
        const salt = payload.subarray(0, 16)
        const verification = payload.subarray(16, 18)
        const ciphertext = payload.subarray(18, payload.length - 10)
        const mac = payload.subarray(payload.length - 10)
        const keys = aesKeys(password, salt, 3)
        if (keys.verification[0] !== verification[0] || keys.verification[1] !== verification[1]) {
          throw new Error(`zip: incorrect password for ${name}`)
        }
        const expectedMac = createHmac('sha1', keys.macKey).update(ciphertext).digest().subarray(0, 10)
        if (!Buffer.from(expectedMac).equals(Buffer.from(mac))) throw new Error(`zip: authentication failed for ${name}`)
        payload = aesCtr(keys.key, false)(ciphertext)
      }
    }

    let output: Uint8Array = payload
    if (entry.method === 'deflate' && payload.length > 0) output = new Uint8Array(inflateRawSync(payload))
    if (verify && entry.encryption !== 'aes' && crc32(output) !== entry.crc32) {
      this.metrics.crcFailures++
      throw new Error(`zip: CRC mismatch for ${name}`)
    }
    this.metrics.entriesRead++
    this.metrics.bytesRead += output.length
    return output
  }

  text(name: string, password?: string): string {
    return new TextDecoder().decode(this.read(name, password))
  }

  /** Read every non-directory entry into a name → bytes map. */
  readAll(password?: string): Map<string, Uint8Array> {
    const result = new Map<string, Uint8Array>()
    for (const entry of this.entries) {
      if (entry.isDirectory) continue
      result.set(entry.name, this.read(entry.name, password))
    }
    return result
  }
}
