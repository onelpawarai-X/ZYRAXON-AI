# @zyraxon-ai/own-event-bus

Replaces `@solid-primitives/event-bus`. Typed event bus.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- Fully typed `createEventBus<Events>()` with `emit`, `emitAsync`, `on`, `once`, `onAny`, `off`, `clear`.
- Error isolation (with an `onError` hook), optional bounded history and listener-count metrics.
- Scoped buses (`bus.scope("admin")`) delegate to the parent so history and metrics stay unified.
- Reactive bridges: `createEventBusValue`, `createEventBusCounter`, `forwardEvents`.
- Owner-aware disposal and safe dispatch when handlers unsubscribe mid-emit.

## Usage

```ts
type Events = { "user:login": { id: number } }

const bus = createEventBus<Events>({ historyLimit: 20 })
bus.on("user:login", (user) => console.log(user.id))
bus.emit("user:login", { id: 7 })
```

## Internal dependencies

`@zyraxon-ai/own-reactive`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
