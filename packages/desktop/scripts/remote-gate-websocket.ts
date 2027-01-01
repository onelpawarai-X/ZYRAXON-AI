// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * The app's event stream is a websocket, so a remote browser is useless unless the
 * front door relays one. This is a script rather than a `node --test` case because
 * the upgrade handshake needs a real socket pair, which the test runner in this
 * repository does not drive reliably; it exits non-zero when the relay breaks.
 */

import assert from "node:assert/strict"
import http from "node:http"
import net from "node:net"
import { createRemoteGate } from "../src/main/remote-gate"

const upstream = http.createServer((_request, response) => response.end("plain"))
// An upgraded socket is detached from the server, so it has to be closed by hand.
const upgraded: net.Socket[] = []
upstream.on("upgrade", (_request, socket) => {
  upgraded.push(socket)
  socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n")
  socket.write("hello-from-upstream")
})
await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve))
const appPort = (upstream.address() as net.AddressInfo).port

const probe = net.createServer()
await new Promise<void>((resolve) => probe.listen(0, "0.0.0.0", resolve))
const port = (probe.address() as net.AddressInfo).port
await new Promise<void>((resolve) => probe.close(() => resolve()))

const gate = createRemoteGate({
  targetUrl: `http://127.0.0.1:${appPort}`,
  targetPassword: "server-secret",
  port,
  credentials: { username: "zyraxon", password: "opensesame" },
})
await gate.start()

const received = await new Promise<string>((resolve, reject) => {
  const chunks: string[] = []
  const socket = net.connect(port, "127.0.0.1", () => {
    socket.write(
      [
        "GET /socket HTTP/1.1",
        `Host: 127.0.0.1:${port}`,
        "Connection: Upgrade",
        "Upgrade: websocket",
        "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
        "Sec-WebSocket-Version: 13",
        `Authorization: Basic ${Buffer.from("zyraxon:opensesame").toString("base64")}`,
        "",
        "",
      ].join("\r\n"),
    )
  })
  const done = () => {
    socket.destroy()
    resolve(chunks.join(""))
  }
  socket.on("data", (chunk) => {
    chunks.push(chunk.toString())
    if (chunks.join("").includes("hello-from-upstream")) done()
  })
  socket.on("close", done)
  socket.on("error", reject)
  setTimeout(done, 5000)
})

await gate.stop()
for (const socket of upgraded) socket.destroy()
upstream.closeAllConnections()
await new Promise<void>((resolve) => upstream.close(() => resolve()))

assert.match(received, /101 Switching Protocols/, `the upgrade was not relayed: ${JSON.stringify(received)}`)
assert.match(received, /hello-from-upstream/, "the upstream's first frame never reached the browser")
console.log("remote gate: the websocket relay works")
