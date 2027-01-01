// Copyright (c) 2027 onelpawarai. All rights reserved.

// Minimal in-memory Redis server (RESP2/RESP3 subset) for exercising the client.

import { createServer, type Server, type Socket } from "node:net"

interface Entry {
  value: string
  hash?: Record<string, string>
  list?: string[]
  set?: string[]
  expiresAt?: number
}

const frame = (value: string): Buffer => Buffer.from(value)
const bulk = (value: string | null): Buffer => (value === null ? frame("$-1\r\n") : Buffer.concat([frame(`$${Buffer.byteLength(value)}\r\n`), frame(value), frame("\r\n")]))
const integer = (value: number): Buffer => frame(`:${value}\r\n`)
const simple = (value: string): Buffer => frame(`+${value}\r\n`)
const error = (value: string): Buffer => frame(`-${value}\r\n`)
const array = (values: (string | null)[]): Buffer => Buffer.concat([frame(`*${values.length}\r\n`), ...values.map(bulk)])

export class FakeRedisServer {
  private server: Server | undefined
  private readonly clients = new Set<Socket>()
  private readonly store = new Map<string, Entry>()
  private readonly subscribers = new Map<string, Set<Socket>>()
  port = 0
  commands: string[][] = []
  password: string | undefined
  requireAuth = false

  async start(port = 0): Promise<number> {
    this.server = createServer((socket) => this.handle(socket))
    await new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", () => resolve()))
    this.port = (this.server.address() as { port: number }).port
    return this.port
  }

  async stop(): Promise<void> {
    for (const client of this.clients) client.destroy()
    this.clients.clear()
    if (this.server) await new Promise<void>((resolve) => this.server!.close(() => resolve()))
  }

  seed(key: string, value: string): void {
    this.store.set(key, { value })
  }

  private handle(socket: Socket): void {
    this.clients.add(socket)
    let buffer = Buffer.alloc(0)
    let authenticated = !this.requireAuth
    let queue: Buffer[] | undefined
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk])
      for (;;) {
        const parsed = parseCommand(buffer)
        if (!parsed) return
        buffer = buffer.subarray(parsed.length)
        const args = parsed.args
        this.commands.push(args)
        const command = args[0]!.toUpperCase()
        if (command === "HELLO") {
          const authIndex = args.findIndex((arg) => arg.toUpperCase() === "AUTH")
          if (authIndex >= 0) {
            if (this.password && args[authIndex + 2] === this.password) {
              authenticated = true
              socket.write(simple("OK"))
            } else socket.write(error("WRONGPASS invalid password"))
          } else {
            socket.write(simple("OK"))
          }
          continue
        }
        if (command === "AUTH") {
          if (this.password && args[args.length - 1] === this.password) {
            authenticated = true
            socket.write(simple("OK"))
          } else socket.write(error("WRONGPASS invalid password"))
          continue
        }
        if (!authenticated) {
          socket.write(error("NOAUTH Authentication required."))
          continue
        }
        if (command === "MULTI") {
          queue = []
          socket.write(simple("OK"))
          continue
        }
        if (command === "EXEC") {
          const pending = queue ?? []
          queue = undefined
          socket.write(Buffer.concat([frame(`*${pending.length}\r\n`), ...pending]))
          continue
        }
        if (queue) {
          queue.push(this.execute(args, socket))
          socket.write(simple("QUEUED"))
          continue
        }
        socket.write(this.execute(args, socket))
      }
    })
    socket.on("close", () => {
      this.clients.delete(socket)
      for (const set of this.subscribers.values()) set.delete(socket)
    })
    socket.on("error", () => this.clients.delete(socket))
  }

  private execute(args: string[], socket: Socket): Buffer {
    const command = args[0]!.toUpperCase()
    const key = args[1] ?? ""
    const entry = this.store.get(key)
    const expired = entry?.expiresAt !== undefined && entry.expiresAt < Date.now()
    if (expired) this.store.delete(key)
    switch (command) {
      case "PING":
        return simple("PONG")
      case "SLOW":
        return Buffer.alloc(0)
      case "ECHO":
        return bulk(args[1] ?? "")
      case "SELECT":
      case "CLIENT":
        return simple("OK")
      case "HELLO":
        return simple("OK")
      case "GET": {
        const value = expired ? undefined : entry
        return bulk(value?.value ?? null)
      }
      case "SET": {
        const nx = args.some((arg) => arg.toUpperCase() === "NX")
        if (nx && entry && !expired) return bulk(null)
        const exIndex = args.findIndex((arg) => arg.toUpperCase() === "EX")
        const expiresAt = exIndex >= 0 ? Date.now() + Number(args[exIndex + 1]) * 1000 : undefined
        this.store.set(key, { value: args[2] ?? "", expiresAt })
        return simple("OK")
      }
      case "SETEX":
        this.store.set(key, { value: args[3] ?? "", expiresAt: Date.now() + Number(args[2]) * 1000 })
        return simple("OK")
      case "DEL": {
        let removed = 0
        for (const name of args.slice(1)) if (this.store.delete(name)) removed += 1
        return integer(removed)
      }
      case "EXISTS":
        return integer(expired || !entry ? 0 : 1)
      case "EXPIRE":
        if (!entry) return integer(0)
        entry.expiresAt = Date.now() + Number(args[2]) * 1000
        return integer(1)
      case "TTL":
        if (!entry || entry.expiresAt === undefined) return integer(-1)
        return integer(Math.max(0, Math.round((entry.expiresAt - Date.now()) / 1000)))
      case "INCR":
      case "INCRBY": {
        const next = Number(entry?.value ?? "0") + (command === "INCR" ? 1 : Number(args[2]))
        this.store.set(key, { value: String(next) })
        return integer(next)
      }
      case "HSET": {
        const target = entry ?? { value: "", hash: {} }
        target.hash ??= {}
        for (let index = 2; index < args.length; index += 2) target.hash[args[index]!] = args[index + 1]!
        this.store.set(key, target)
        return integer(Math.floor((args.length - 2) / 2))
      }
      case "HGET": {
        const value = entry?.hash?.[args[2] ?? ""]
        return bulk(value ?? null)
      }
      case "HGETALL": {
        if (!entry?.hash) return array([])
        const flat: string[] = []
        for (const [field, value] of Object.entries(entry.hash)) flat.push(field, value)
        return array(flat)
      }
      case "LPUSH":
      case "RPUSH": {
        const target = entry ?? { value: "" }
        target.list ??= []
        const values = args.slice(2)
        if (command === "LPUSH") target.list.unshift(...values.reverse())
        else target.list.push(...values)
        this.store.set(key, target)
        return integer(target.list.length)
      }
      case "LRANGE": {
        const list = entry?.list ?? []
        const start = Number(args[2])
        const stop = Number(args[3])
        const end = stop < 0 ? list.length + stop + 1 : stop + 1
        return array(list.slice(start, end))
      }
      case "SADD": {
        const target = entry ?? { value: "" }
        target.set ??= []
        for (const member of args.slice(2)) if (!target.set.includes(member)) target.set.push(member)
        this.store.set(key, target)
        return integer(target.set.length)
      }
      case "SMEMBERS":
        return array(entry?.set ?? [])
      case "KEYS":
        return array([...this.store.keys()])
      case "SCAN":
        return Buffer.concat([frame("*2\r\n"), array(["0"]), array([...this.store.keys()])])
      case "SUBSCRIBE": {
        for (const channel of args.slice(1)) {
          let set = this.subscribers.get(channel)
          if (!set) {
            set = new Set()
            this.subscribers.set(channel, set)
          }
          set.add(socket)
        }
        return Buffer.concat([frame("*3\r\n"), bulk("subscribe"), bulk(args[1] ?? ""), integer(1)])
      }
      case "UNSUBSCRIBE":
        return Buffer.concat([frame("*3\r\n"), bulk("unsubscribe"), bulk(args[1] ?? ""), integer(0)])
      case "PUBLISH": {
        const receivers = this.subscribers.get(key)
        let delivered = 0
        for (const client of receivers ?? []) {
          client.write(Buffer.concat([frame("*3\r\n"), bulk("message"), bulk(key), bulk(args[2] ?? "")]))
          delivered += 1
        }
        return integer(delivered)
      }
      case "QUIT":
        socket.end()
        return simple("OK")
      default:
        return error(`ERR unknown command '${args[0]}'`)
    }
  }
}

function parseCommand(buffer: Buffer): { args: string[]; length: number } | undefined {
  if (buffer.length === 0) return undefined
  if (buffer[0] !== 0x2a) throw new Error("expected RESP array")
  const lineEnd = buffer.indexOf("\r\n")
  if (lineEnd === -1) return undefined
  const count = Number(buffer.toString("utf8", 1, lineEnd))
  let offset = lineEnd + 2
  const args: string[] = []
  for (let index = 0; index < count; index += 1) {
    const headerEnd = buffer.indexOf("\r\n", offset)
    if (headerEnd === -1) return undefined
    const length = Number(buffer.toString("utf8", offset + 1, headerEnd))
    const start = headerEnd + 2
    if (buffer.length < start + length + 2) return undefined
    args.push(buffer.toString("utf8", start, start + length))
    offset = start + length + 2
  }
  return { args, length: offset }
}
