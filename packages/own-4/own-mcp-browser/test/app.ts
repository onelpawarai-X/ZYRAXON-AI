// Copyright (c) 2027 onelpawarai. All rights reserved.

const PAGE = `<!doctype html>
<html>
  <head><title>MCP Fixture</title></head>
  <body>
    <h1>MCP Fixture</h1>
    <label for="q">Search</label>
    <input id="q" name="q" placeholder="Search terms" />
    <select id="sort"><option value="relevance">Relevance</option><option value="date">Date</option></select>
    <input id="flag" type="checkbox" />
    <button id="go" onclick="document.getElementById('out').textContent = 'results:' + document.getElementById('q').value">Search</button>
    <p id="out">idle</p>
    <button id="alert" onclick="window.confirm('Delete everything?')">Delete</button>
    <a href="/second" id="next">Second page</a>
    <script>console.log('mcp-fixture-ready')</script>
  </body>
</html>`

export function startApp() {
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url)
      if (url.pathname === "/") return new Response(PAGE, { headers: { "content-type": "text/html" } })
      if (url.pathname === "/second") return new Response("<!doctype html><title>Second</title><h1>Second</h1>", { headers: { "content-type": "text/html" } })
      if (url.pathname === "/api/items") return Response.json({ items: ["a", "b"] })
      return new Response("missing", { status: 404 })
    },
  })
  return { url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) }
}
