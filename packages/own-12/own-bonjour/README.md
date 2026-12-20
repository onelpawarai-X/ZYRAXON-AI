# @zyraxon-ai/own-bonjour

Replaces [`bonjour-service`](https://www.npmjs.com/package/bonjour-service) · zero runtime dependencies · 20 Bun tests

mDNS/DNS-SD with a dependency-free wire codec, a responder that answers PTR/SRV/TXT/A/AAAA queries and a browser that tracks TTLs and emits up/down events.

## Why this exists

`bonjour-service` is part of the own-stack migration: every runtime dependency must be replaceable by code we control. This package implements the protocol directly (SigV4/Shared Key signing, REST/GraphQL semantics, DNS wire format, config parsing) instead of wrapping the upstream SDK.

## Features

- DNS codec: name compression on encode and decode, A/AAAA/PTR/SRV/TXT records, TXT key/value encoding, pointer-loop protection
- `Responder` builds PTR answers with SRV/TXT/A additionals, echoes questions for unicast-response (QU) queries, and produces probe/announcement/goodbye packets
- Runs over a real UDP socket (multicast group membership, best-effort) or can be driven directly with buffers in tests
- `Browser` resolves instance → host/port/TXT/addresses, de-duplicates refreshes, expires by TTL and emits `down` on goodbye (TTL 0)
- Helpers: `serviceInstanceName`, `serviceTypeName`, `recordName`, `expandIpv6`

## Usage

```ts
import { Responder, Browser } from "@zyraxon-ai/own-bonjour";

const responder = new Responder({ hostname: "zyraxon.local" });
responder.add({ name: "Api", type: "http", port: 8080, txt: { path: "/v1" } });
responder.start();

const browser = new Browser({ type: "http" });
browser.on("up", (service) => console.log(service.name, service.addresses));
// browser.handleMessage(packet) when driving without sockets
```

## Testing

```bash
bun test        # 20 tests
bun run typecheck
```

Tests exercise real code paths against in-process servers (no mocking of our own modules).

## Notes and gaps

No probing conflict resolution loop or NSEC records yet; `start()` announces immediately instead of probing for 750 ms.
