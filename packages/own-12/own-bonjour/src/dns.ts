// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * DNS wire format for mDNS/DNS-SD.
 *
 * Implements the subset the responder and browser need: name compression on
 * both encode and decode, A/AAAA/PTR/SRV/TXT records, TXT key/value encoding
 * and message assembly with the mDNS cache-flush bit.
 */

export const MDNS_PORT = 5353;
export const MDNS_ADDRESS = "224.0.0.251";
export const MDNS_ADDRESS_V6 = "ff02::fb";

export const RECORD_TYPES = { A: 1, PTR: 12, TXT: 16, AAAA: 28, SRV: 33, NSEC: 47, ANY: 255 } as const;
export type RecordTypeName = keyof typeof RECORD_TYPES;

export const CLASS_IN = 1;
/** Cache-flush bit used by mDNS on unique records. */
export const CACHE_FLUSH = 0x8000;

export interface DnsQuestion {
  name: string;
  type: number;
  /** Unicast-response requested. */
  unicastResponse?: boolean;
}

export interface DnsRecord {
  name: string;
  type: number;
  class: number;
  ttl: number;
  cacheFlush?: boolean;
  data: RecordData;
}

export type RecordData =
  | { kind: "a"; address: string }
  | { kind: "aaaa"; address: string }
  | { kind: "ptr"; target: string }
  | { kind: "srv"; priority: number; weight: number; port: number; target: string }
  | { kind: "txt"; entries: Record<string, string> }
  | { kind: "raw"; bytes: Uint8Array };

export interface DnsMessage {
  id: number;
  isResponse: boolean;
  authoritative?: boolean;
  questions: DnsQuestion[];
  answers: DnsRecord[];
  additionals: DnsRecord[];
}

export class DnsFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DnsFormatError";
  }
}

/** Encodes a DNS name into label form. */
export function encodeName(name: string): Uint8Array {
  const labels = name.replace(/\.$/, "").split(".").filter(Boolean);
  const parts: number[] = [];
  for (const label of labels) {
    const bytes = new TextEncoder().encode(label);
    if (bytes.byteLength > 63) throw new DnsFormatError(`label "${label}" exceeds 63 bytes`);
    parts.push(bytes.byteLength, ...bytes);
  }
  parts.push(0);
  if (parts.length > 255) throw new DnsFormatError("name exceeds 255 bytes");
  return new Uint8Array(parts);
}

/** Decodes a name at `offset`, following compression pointers. */
export function decodeName(buffer: Uint8Array, offset: number): { name: string; offset: number } {
  const labels: string[] = [];
  let cursor = offset;
  let jumped = false;
  let jumps = 0;
  let nextOffset = offset;

  for (;;) {
    if (cursor >= buffer.byteLength) throw new DnsFormatError("name runs past the end of the packet");
    const length = buffer[cursor]!;
    if (length === 0) {
      if (!jumped) nextOffset = cursor + 1;
      break;
    }
    if ((length & 0xc0) === 0xc0) {
      if (cursor + 1 >= buffer.byteLength) throw new DnsFormatError("truncated compression pointer");
      const pointer = ((length & 0x3f) << 8) | buffer[cursor + 1]!;
      if (!jumped) nextOffset = cursor + 2;
      jumped = true;
      if (++jumps > 16) throw new DnsFormatError("compression pointer loop");
      cursor = pointer;
      continue;
    }
    if (length > 63) throw new DnsFormatError(`invalid label length ${length}`);
    const start = cursor + 1;
    const end = start + length;
    if (end > buffer.byteLength) throw new DnsFormatError("label runs past the end of the packet");
    labels.push(new TextDecoder().decode(buffer.subarray(start, end)));
    cursor = end;
  }

  return { name: labels.join("."), offset: nextOffset };
}

/** Decodes a full DNS/mDNS message. */
export function decodeMessage(buffer: Uint8Array): DnsMessage {
  if (buffer.byteLength < 12) throw new DnsFormatError("packet is shorter than the DNS header");
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const id = view.getUint16(0);
  const flags = view.getUint16(2);
  const questionCount = view.getUint16(4);
  const answerCount = view.getUint16(6);
  const authorityCount = view.getUint16(8);
  const additionalCount = view.getUint16(10);

  let offset = 12;
  const questions: DnsQuestion[] = [];
  for (let index = 0; index < questionCount; index++) {
    const decoded = decodeName(buffer, offset);
    offset = decoded.offset;
    if (offset + 4 > buffer.byteLength) throw new DnsFormatError("truncated question");
    const type = view.getUint16(offset);
    const klass = view.getUint16(offset + 2);
    offset += 4;
    questions.push({ name: decoded.name, type, unicastResponse: (klass & CACHE_FLUSH) !== 0 });
  }

  const readRecords = (count: number): DnsRecord[] => {
    const records: DnsRecord[] = [];
    for (let index = 0; index < count; index++) {
      const decoded = decodeName(buffer, offset);
      offset = decoded.offset;
      if (offset + 10 > buffer.byteLength) throw new DnsFormatError("truncated record header");
      const type = view.getUint16(offset);
      const klass = view.getUint16(offset + 2);
      const ttl = view.getUint32(offset + 4);
      const length = view.getUint16(offset + 8);
      offset += 10;
      const dataStart = offset;
      const dataEnd = dataStart + length;
      if (dataEnd > buffer.byteLength) throw new DnsFormatError("record data runs past the end of the packet");

      let data: RecordData;
      switch (type) {
        case RECORD_TYPES.A:
          data = { kind: "a", address: `${buffer[dataStart]}.${buffer[dataStart + 1]}.${buffer[dataStart + 2]}.${buffer[dataStart + 3]}` };
          break;
        case RECORD_TYPES.AAAA: {
          const parts: string[] = [];
          for (let index2 = 0; index2 < 8; index2++) {
            parts.push(view.getUint16(dataStart + index2 * 2).toString(16));
          }
          data = { kind: "aaaa", address: parts.join(":") };
          break;
        }
        case RECORD_TYPES.PTR:
          data = { kind: "ptr", target: decodeName(buffer, dataStart).name };
          break;
        case RECORD_TYPES.SRV: {
          const priority = view.getUint16(dataStart);
          const weight = view.getUint16(dataStart + 2);
          const port = view.getUint16(dataStart + 4);
          data = { kind: "srv", priority, weight, port, target: decodeName(buffer, dataStart + 6).name };
          break;
        }
        case RECORD_TYPES.TXT: {
          const entries: Record<string, string> = {};
          let cursor = dataStart;
          while (cursor < dataEnd) {
            const entryLength = buffer[cursor]!;
            cursor += 1;
            if (cursor + entryLength > dataEnd) break;
            const entry = new TextDecoder().decode(buffer.subarray(cursor, cursor + entryLength));
            cursor += entryLength;
            const separator = entry.indexOf("=");
            if (separator === -1) entries[entry] = "";
            else entries[entry.slice(0, separator)] = entry.slice(separator + 1);
          }
          data = { kind: "txt", entries };
          break;
        }
        default:
          data = { kind: "raw", bytes: buffer.slice(dataStart, dataEnd) };
      }

      records.push({ name: decoded.name, type, class: klass & 0x7fff, ttl, cacheFlush: (klass & CACHE_FLUSH) !== 0, data });
      offset = dataEnd;
    }
    return records;
  };

  const answers = readRecords(answerCount);
  const authorities = readRecords(authorityCount);
  const additionals = readRecords(additionalCount);
  void authorities;

  return {
    id,
    isResponse: (flags & 0x8000) !== 0,
    authoritative: (flags & 0x0400) !== 0,
    questions,
    answers,
    additionals,
  };
}

export interface EncodeMessageOptions {
  id?: number;
  isResponse?: boolean;
  authoritative?: boolean;
  questions?: DnsQuestion[];
  answers?: DnsRecord[];
  additionals?: DnsRecord[];
}

/** Encodes a message, compressing repeated names. */
export function encodeMessage(message: EncodeMessageOptions): Uint8Array {
  const chunks: number[] = [];
  const nameOffsets = new Map<string, number>();

  const writeUint16 = (value: number) => {
    chunks.push((value >> 8) & 0xff, value & 0xff);
  };
  const writeUint32 = (value: number) => {
    chunks.push((value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
  };

  const writeName = (name: string) => {
    const normalized = name.replace(/\.$/, "");
    const known = nameOffsets.get(normalized);
    if (known !== undefined) {
      chunks.push(0xc0 | (known >> 8), known & 0xff);
      return;
    }
    nameOffsets.set(normalized, chunks.length);
    chunks.push(...encodeName(normalized));
  };

  writeUint16(message.id ?? 0);
  let flags = 0;
  if (message.isResponse) flags |= 0x8000;
  if (message.authoritative) flags |= 0x0400;
  writeUint16(flags);
  writeUint16(message.questions?.length ?? 0);
  writeUint16(message.answers?.length ?? 0);
  writeUint16(0);
  writeUint16(message.additionals?.length ?? 0);

  for (const question of message.questions ?? []) {
    writeName(question.name);
    writeUint16(question.type);
    writeUint16(question.unicastResponse ? CLASS_IN | CACHE_FLUSH : CLASS_IN);
  }

  const writeRecords = (records: DnsRecord[]) => {
    for (const record of records) {
      writeName(record.name);
      writeUint16(record.type);
      writeUint16(record.class | (record.cacheFlush ? CACHE_FLUSH : 0));
      writeUint32(record.ttl);
      const dataStart = chunks.length;
      writeUint16(0); // placeholder for rdlength

      switch (record.data.kind) {
        case "a": {
          for (const part of record.data.address.split(".")) chunks.push(Number(part) & 0xff);
          break;
        }
        case "aaaa": {
          const groups = expandIpv6(record.data.address);
          for (const group of groups) writeUint16(group);
          break;
        }
        case "ptr":
          writeName(record.data.target);
          break;
        case "srv":
          writeUint16(record.data.priority);
          writeUint16(record.data.weight);
          writeUint16(record.data.port);
          writeName(record.data.target);
          break;
        case "txt": {
          const encoder = new TextEncoder();
          const entries = Object.entries(record.data.entries);
          if (entries.length === 0) chunks.push(0);
          for (const [key, value] of entries) {
            const entry = encoder.encode(value === "" ? key : `${key}=${value}`);
            if (entry.byteLength > 255) throw new DnsFormatError(`TXT entry "${key}" exceeds 255 bytes`);
            chunks.push(entry.byteLength, ...entry);
          }
          break;
        }
        case "raw":
          chunks.push(...record.data.bytes);
          break;
      }

      const length = chunks.length - dataStart - 2;
      chunks[dataStart] = (length >> 8) & 0xff;
      chunks[dataStart + 1] = length & 0xff;
    }
  };

  writeRecords(message.answers ?? []);
  writeRecords(message.additionals ?? []);

  return new Uint8Array(chunks);
}

export function expandIpv6(address: string): number[] {
  const [head, tail] = address.split("::");
  const headGroups = head ? head.split(":").filter(Boolean) : [];
  const tailGroups = tail ? tail.split(":").filter(Boolean) : [];
  const missing = 8 - headGroups.length - tailGroups.length;
  const groups = [...headGroups, ...Array.from({ length: Math.max(0, missing) }, () => "0"), ...tailGroups];
  return groups.slice(0, 8).map((group) => Number.parseInt(group, 16) || 0);
}

/** Normalises a service instance into `Name._type._tcp.local`. */
export function serviceInstanceName(name: string, type: string, protocol: "tcp" | "udp" = "tcp", domain = "local"): string {
  const base = type.startsWith("_") ? type : `_${type}`;
  const withProtocol = base.includes("._tcp") || base.includes("._udp") ? base : `${base}._${protocol}`;
  return `${name}.${withProtocol}.${domain}`;
}

export function serviceTypeName(type: string, protocol: "tcp" | "udp" = "tcp", domain = "local"): string {
  const base = type.startsWith("_") ? type : `_${type}`;
  return base.includes("._tcp") || base.includes("._udp") ? `${base}.${domain}` : `${base}._${protocol}.${domain}`;
}

export function recordName(record: DnsRecord): string {
  switch (record.data.kind) {
    case "ptr":
      return record.data.target;
    case "srv":
      return `${record.data.target}:${record.data.port}`;
    case "a":
    case "aaaa":
      return record.data.address;
    case "txt":
      return JSON.stringify(record.data.entries);
    default:
      return `<raw ${record.data.bytes.byteLength}b>`;
  }
}
