// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { crc32, ZipReader, ZipWriter } from '../src/index.ts'

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

describe('crc32', () => {
  test('matches known vectors', () => {
    expect(crc32(new TextEncoder().encode(''))).toBe(0)
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    expect(crc32(new TextEncoder().encode('The quick brown fox jumps over the lazy dog'))).toBe(0x414fa339)
  })
})

describe('writer and reader', () => {
  test('round-trips stored and deflated entries', () => {
    const writer = new ZipWriter()
    writer.add({ name: 'hello.txt', data: 'hello world', method: 'store' })
    writer.add({ name: 'big.txt', data: 'compress me '.repeat(500), method: 'deflate' })
    const archive = writer.build()

    const reader = ZipReader.open(archive)
    expect(reader.entries.map((entry) => entry.name)).toEqual(['hello.txt', 'big.txt'])
    expect(reader.text('hello.txt')).toBe('hello world')
    expect(reader.text('big.txt')).toBe('compress me '.repeat(500))
    const big = reader.meta('big.txt')!
    expect(big.method).toBe('deflate')
    expect(big.compressedSize).toBeLessThan(big.size)
  })

  test('keeps directory entries and UTF-8 names', () => {
    const writer = new ZipWriter()
    writer.addDirectory('assets')
    writer.add({ name: 'assets/日本語.txt', data: 'こんにちは' })
    const reader = ZipReader.open(writer.build())
    expect(reader.meta('assets/')!.isDirectory).toBe(true)
    expect(reader.text('assets/日本語.txt')).toBe('こんにちは')
    expect(reader.read('assets/')).toEqual(new Uint8Array(0))
  })

  test('stores archive and entry comments and mtimes', () => {
    const mtime = new Date(2024, 4, 17, 10, 30, 12)
    const writer = new ZipWriter({ comment: 'archive comment' })
    writer.add({ name: 'a.txt', data: 'a', mtime, comment: 'entry comment' })
    const reader = ZipReader.open(writer.build())
    expect(reader.comment).toBe('archive comment')
    const meta = reader.meta('a.txt')!
    expect(meta.comment).toBe('entry comment')
    expect(meta.mtime.getFullYear()).toBe(2024)
    expect(meta.mtime.getHours()).toBe(10)
  })

  test('writes ZIP64 structures when forced', () => {
    const writer = new ZipWriter({ forceZip64: true })
    writer.add({ name: 'z.txt', data: 'zip64' })
    const archive = writer.build()
    const reader = ZipReader.open(archive)
    expect(reader.text('z.txt')).toBe('zip64')
    expect(reader.entries[0]!.name).toBe('z.txt')
  })

  test('encrypts with AES-256 and rejects wrong passwords', () => {
    const writer = new ZipWriter()
    writer.add({ name: 'secret.txt', data: 'classified payload', password: 'hunter2', encryption: 'aes' })
    const reader = ZipReader.open(writer.build())
    expect(reader.meta('secret.txt')!.encryption).toBe('aes')
    expect(reader.text('secret.txt', 'hunter2')).toBe('classified payload')
    expect(() => reader.read('secret.txt', 'wrong')).toThrow('incorrect password')
    expect(() => reader.read('secret.txt')).toThrow('is encrypted')
  })

  test('encrypts with ZipCrypto and rejects wrong passwords', () => {
    const writer = new ZipWriter()
    writer.add({ name: 'legacy.txt', data: 'legacy secret', password: 'pw', encryption: 'zipcrypto' })
    const reader = ZipReader.open(writer.build())
    expect(reader.meta('legacy.txt')!.encryption).toBe('zipcrypto')
    expect(reader.text('legacy.txt', 'pw')).toBe('legacy secret')
    expect(() => reader.read('legacy.txt', 'nope')).toThrow('incorrect password')
  })

  test('readAll skips directories and collects files', () => {
    const writer = new ZipWriter()
    writer.addDirectory('dir')
    writer.add({ name: 'dir/one.txt', data: '1' })
    writer.add({ name: 'two.txt', data: '2' })
    const all = ZipReader.open(writer.build()).readAll()
    expect([...all.keys()]).toEqual(['dir/one.txt', 'two.txt'])
    expect(text(all.get('two.txt')!)).toBe('2')
  })

  test('detects CRC corruption', () => {
    const writer = new ZipWriter()
    writer.add({ name: 'x.txt', data: 'payload', method: 'store' })
    const archive = writer.build()
    const index = archive.indexOf(0x70) // first byte of "payload"
    archive[index] = 0x71
    const reader = ZipReader.open(archive)
    expect(() => reader.read('x.txt')).toThrow('CRC mismatch')
    expect(reader.metrics.crcFailures).toBe(1)
  })

  test('rejects unsafe entry names', () => {
    expect(() => new ZipWriter().add({ name: '../escape', data: '' })).toThrow('unsafe entry name')
    expect(() => new ZipWriter().add({ name: '/abs', data: '' })).toThrow('unsafe entry name')
    expect(() => new ZipWriter().add({ name: '', data: '' })).toThrow('entry name is required')
  })

  test('reports metrics and missing entries', () => {
    const writer = new ZipWriter()
    writer.add({ name: 'm.txt', data: 'metrics' })
    expect(writer.entryCount).toBe(1)
    const archive = writer.build()
    expect(writer.metrics.entriesWritten).toBe(1)
    expect(writer.metrics.bytesWritten).toBe(archive.length)
    const reader = ZipReader.open(archive)
    reader.read('m.txt')
    expect(reader.metrics.entriesRead).toBe(1)
    expect(reader.has('m.txt')).toBe(true)
    expect(reader.has('nope')).toBe(false)
    expect(() => reader.read('nope')).toThrow('entry not found')
  })

  test('rejects buffers without an EOCD record', () => {
    expect(() => ZipReader.open(new Uint8Array(64))).toThrow('end of central directory not found')
  })

  test('normalises backslashes and empty payloads', () => {
    const writer = new ZipWriter()
    writer.add({ name: 'win\\path.txt', data: '' })
    const reader = ZipReader.open(writer.build())
    expect(reader.entries[0]!.name).toBe('win/path.txt')
    expect(reader.read('win/path.txt')).toEqual(new Uint8Array(0))
  })
})
