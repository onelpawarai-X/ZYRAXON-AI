# @zyraxon-ai/own-https-proxy-agent

> Own-stack replacement for `https-proxy-agent` · zero runtime dependencies · MIT

HTTP CONNECT tunnelling with proxy auth and metrics.

## Highlights
- `connectThroughProxy()` performs the CONNECT handshake, parses status and headers, keeps trailing bytes and rejects `407` with a `ProxyError` carrying the status code.
- `HttpsProxyAgent` extends `http.Agent`: `createConnection()` for Node-style clients, `connect()` for direct sockets (TLS upgrade via `secureSocket`), `request()` for one-shot calls and `fromEnv()` for `https_proxy` style configuration.
- **Metrics** — `tunnels`, `failures`, `secured`, `active`; optional `onEvent` emits `connect`/`tunnel`/`error`.
- Timeouts and malformed proxy responses surface as errors instead of hangs.

## Usage
```ts
import { HttpsProxyAgent } from '@zyraxon-ai/own-https-proxy-agent'

const agent = HttpsProxyAgent.fromEnv()!
const response = await agent.request({ host: 'example.com', port: 443, secure: true, path: '/' })
```

## Testing

```bash
cd packages/own-9/own-https-proxy-agent
bun test
tsc --noEmit -p tsconfig.json
```
