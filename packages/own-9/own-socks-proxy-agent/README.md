# @zyraxon-ai/own-socks-proxy-agent

> Own-stack replacement for `socks-proxy-agent` · zero runtime dependencies · MIT

SOCKS4/4a/5 client and tunnelling agent.

## Highlights
- **Protocol** — SOCKS5 greeting/auth/CONNECT with IPv4, IPv6 and hostname addresses plus reply-code mapping; SOCKS4 and SOCKS4a fallback.
- **Auth** — username/password sub-negotiation with explicit errors for missing or rejected credentials.
- **Agent** — `SocksProxyAgent` extends `http.Agent` (`connect`, `createConnection`, `request`, `fromEnv`); `socksConnect()` returns a raw tunnel.
- **Robustness** — an overall deadline (`timeout`) that still fires after connect, `SocksError` carrying reply codes, and `metrics` (`tunnels`, `failures`, `active`).

## Usage
```ts
import { SocksProxyAgent } from '@zyraxon-ai/own-socks-proxy-agent'

const agent = new SocksProxyAgent('socks5://user:pass@127.0.0.1:1080')
const res = await agent.request({ host: 'internal.example', port: 80, path: '/health' })
```

## Testing

```bash
cd packages/own-9/own-socks-proxy-agent
bun test
tsc --noEmit -p tsconfig.json
```
