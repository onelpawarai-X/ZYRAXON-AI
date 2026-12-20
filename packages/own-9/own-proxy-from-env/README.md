# @zyraxon-ai/own-proxy-from-env

> Own-stack replacement for `proxy-from-env` · zero runtime dependencies · MIT

Proxy resolution from environment variables, `NO_PROXY` included.

## Highlights
- Per-scheme variables (`http_proxy`, `https_proxy`, `ws_proxy`, `ftp_proxy`), `ALL_PROXY` fallback, uppercase variants and npm aliases (`npm_config_*`), with npm taking precedence.
- **NO_PROXY** — exact hosts, `.domain` suffixes, `*.wildcard`, `host:port` pairs, IPv4/IPv6 addresses and CIDR blocks (`10.0.0.0/8`, `2001:db8::/32`).
- `parseProxy()` returns `{ protocol, hostname, port, auth }`; `normalizeProxyUrl()` adds a missing scheme.

## Usage
```ts
import { getProxyForUrl, parseProxy } from '@zyraxon-ai/own-proxy-from-env'

const proxy = getProxyForUrl('https://api.example.com', process.env)
if (proxy) console.log(parseProxy(proxy))
```

## Testing

```bash
cd packages/own-9/own-proxy-from-env
bun test
tsc --noEmit -p tsconfig.json
```
