# @zyraxon-ai/own-i18n

Replaces `@solid-primitives/i18n`. Reactive i18n with ICU messages.

- **Zero third-party runtime dependencies** (Bun/Node built-ins and `@zyraxon-ai/*` only)
- **SSR-safe** - no DOM access at module scope; platform objects are injectable
- **Typed API** - strict TypeScript, accessor-based state
- **Tested** - real code paths, no mocks of the module under test

## Features

- ICU-style messages: interpolation, `plural`, `selectordinal`, `select`, exact `=0` branches and `#` substitution.
- Nested dictionaries with dot-path keys, flattening, fallback dictionaries and missing-key hooks.
- Locale-aware `Intl` helpers (`number`, `date`, `relative`, `plural`) with formatter caching.
- Reactive `createI18n` (locale and dictionary accessors) plus a pure `createTranslator` for non-reactive use.

## Usage

```ts
import { createI18n } from "@zyraxon-ai/own-i18n"

const i18n = createI18n({
  locale: "en",
  dict: { items: "{count, plural, =0 {No items} one {# item} other {# items}}" },
})

i18n.t("items", { count: 0 }) // "No items"
i18n.setLocale("de")
```

## Internal dependencies

`@zyraxon-ai/own-reactive`

## Testing

```bash
bun test                                  # this package
tsgo --noEmit -p tsconfig.json            # typecheck
```

See the [group README](../README.md) for the full replacement map.
