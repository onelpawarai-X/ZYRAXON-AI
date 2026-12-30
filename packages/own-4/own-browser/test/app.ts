// Copyright (c) 2026 onelpawarai. All rights reserved.

import type { Server } from "bun"
const PAGE = `<!doctype html>
<html>
  <head><title>Zyraxon Test App</title></head>
  <body>
    <h1 id="title">Zyraxon Browser Test</h1>
    <form id="login-form" onsubmit="event.preventDefault(); document.getElementById('result').textContent = 'submitted:' + document.getElementById('email').value">
      <label for="email">Email</label>
      <input id="email" name="email" placeholder="you@example.com" />
      <label for="password">Password</label>
      <input id="password" name="password" type="password" />
      <select id="role" name="role">
        <option value="admin">Administrator</option>
        <option value="user">User</option>
      </select>
      <input id="terms" type="checkbox" name="terms" />
      <button type="submit" data-testid="submit-login" id="submit-btn">Sign in</button>
    </form>
    <p id="result">idle</p>
    <ul id="list">
      <li class="item">Alpha</li>
      <li class="item">Beta</li>
      <li class="item">Gamma</li>
    </ul>
    <div id="hidden" style="display:none">invisible</div>
    <button id="counter" onclick="this.dataset.count = String(Number(this.dataset.count || '0') + 1)">Increment</button>
    <button id="popup" onclick="window.open('/second', 'popup', 'width=400,height=300')">Open popup</button>
    <script>
      console.log('app-ready');
      window.__appLoaded = true;
      setTimeout(() => { throw new Error('boom-from-app') }, 50);
    </script>
  </body>
</html>`

const SECOND = `<!doctype html><html><head><title>Second</title></head><body><h1 id="second">Second Page</h1><a href="/" id="back">Back</a></body></html>`

export interface TestApp {
  url: string
  port: number
  hits: string[]
  stop(): void
}

export function startApp(): TestApp {
  const hits: string[] = []
  const server: Server<undefined> = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      hits.push(url.pathname)
      if (url.pathname === "/") return new Response(PAGE, { headers: { "content-type": "text/html" } })
      if (url.pathname === "/second") return new Response(SECOND, { headers: { "content-type": "text/html" } })
      if (url.pathname === "/api/data") return Response.json({ ok: true, items: [1, 2, 3] })
      if (url.pathname === "/api/text") return new Response("plain-payload", { headers: { "content-type": "text/plain" } })
      if (url.pathname === "/redirect") return Response.redirect(`http://127.0.0.1:${server.port}/second`, 302)
      if (url.pathname === "/slow") {
        await Bun.sleep(150)
        return Response.json({ slow: true })
      }
      if (url.pathname === "/echo" && request.method === "POST") {
        const body = await request.text()
        return Response.json({ received: body })
      }
      if (url.pathname === "/missing") return new Response("not found", { status: 404 })
      return new Response("unknown", { status: 404 })
    },
  })
  return {
    url: `http://127.0.0.1:${server.port}`,
    port: server.port ?? 0,
    hits,
    stop: () => server.stop(true),
  }
}
