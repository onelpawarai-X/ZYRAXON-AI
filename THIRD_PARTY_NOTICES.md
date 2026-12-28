# Third-party notices

ZYRAXON AI is built on its own code first. The libraries below are the third-party packages that are **still** in the build. Each one stays under its own licence, and each copyright belongs to its authors.

This file is generated from the dependency graph by `bun scripts/notices.ts`. It covers every third-party package that a workspace package declares as a **runtime** dependency, which is the code that can end up inside a shipped build. Build-only tooling (test runners, bundlers, linters) is not listed because it never ships. Own packages (`@zyraxon-ai/own-*`) are our code and are listed in [`OWN-LIBRARIES.md`](OWN-LIBRARIES.md) instead.

As more of the stack becomes ours (see [`docs/OWN-STACK.md`](docs/OWN-STACK.md)), those packages are **removed from this file**. When it is empty, ZYRAXON has no third-party runtime code left.

Third-party packages remaining: **214**

| Package | Version | Licence | Copyright | Official link |
|---|---|---|---|---|
| `@actions/core` | 1.11.1 | MIT | Copyright 2019 GitHub | [npm](https://www.npmjs.com/package/@actions/core) · [home](https://github.com/actions/toolkit/tree/main/packages/core) |
| `@actions/github` | 6.0.1 | MIT | Copyright 2019 GitHub | [npm](https://www.npmjs.com/package/@actions/github) · [home](https://github.com/actions/toolkit/tree/main/packages/github) |
| `@agentclientprotocol/sdk` | 0.21.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@agentclientprotocol/sdk) · [home](https://github.com/agentclientprotocol/typescript-sdk#readme) |
| `@ai-sdk/alibaba` | 1.0.17 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/alibaba) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/amazon-bedrock` | 4.0.112 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/amazon-bedrock) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/anthropic` | 3.0.82 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/anthropic) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/azure` | 3.0.88 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/azure) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/cerebras` | 2.0.41 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/cerebras) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/cohere` | 3.0.27 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/cohere) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/deepinfra` | 2.0.41 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/deepinfra) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/gateway` | 3.0.104 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/gateway) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/google` | 3.0.73 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/google) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/google-vertex` | 4.0.128 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/google-vertex) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/groq` | 3.0.31 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/groq) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/mistral` | 3.0.27 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/mistral) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/openai` | 3.0.48 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/openai) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/openai-compatible` | 2.0.37 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/openai-compatible) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/perplexity` | 3.0.26 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/perplexity) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/provider` | 3.0.8 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/provider) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/provider-utils` | 4.0.23 | Apache-2.0 | Copyright (c) the Apache-2.0 authors | [npm](https://www.npmjs.com/package/@ai-sdk/provider-utils) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/togetherai` | 2.0.41 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/togetherai) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/vercel` | 2.0.39 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/vercel) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/xai` | 3.0.102 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/xai) · [home](https://ai-sdk.dev/docs) |
| `@astrojs/cloudflare` | 12.6.3 | MIT | Copyright (c) 2021 Fred K. Schott | [npm](https://www.npmjs.com/package/@astrojs/cloudflare) · [home](https://docs.astro.build/en/guides/integrations-guide/cloudflare/) |
| `@astrojs/markdown-remark` | 6.3.1 | MIT | Copyright (c) 2021 Fred K. Schott | [npm](https://www.npmjs.com/package/@astrojs/markdown-remark) · [home](https://astro.build) |
| `@astrojs/solid-js` | 5.1.0 | MIT | Copyright (c) 2021 Fred K. Schott | [npm](https://www.npmjs.com/package/@astrojs/solid-js) · [home](https://docs.astro.build/en/guides/integrations-guide/solid-js/) |
| `@astrojs/starlight` | 0.34.3 | MIT | Copyright (c) 2023 [Astro contributors](https://github.com/withastro/starlight/graphs/contributors) | [npm](https://www.npmjs.com/package/@astrojs/starlight) · [home](https://starlight.astro.build) |
| `@aws-sdk/client-athena` | 3.933.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/client-athena) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/clients/client-athena) |
| `@aws-sdk/client-firehose` | 3.933.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/client-firehose) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/clients/client-firehose) |
| `@aws-sdk/client-s3` | 3.1156.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/client-s3) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/clients/client-s3) |
| `@aws-sdk/client-sts` | 3.782.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/client-sts) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/clients/client-sts) |
| `@aws-sdk/credential-providers` | 3.1057.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/credential-providers) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages/credential-providers) |
| `@clack/prompts` | 1.0.0-alpha.1 | MIT | Copyright (c) Nate Moore | [npm](https://www.npmjs.com/package/@clack/prompts) · [home](https://github.com/bombshell-dev/clack/tree/main/packages/prompts#readme) |
| `@cloudflare/vite-plugin` | 1.15.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@cloudflare/vite-plugin) · [home](https://github.com/cloudflare/workers-sdk/tree/main/packages/vite-plugin-cloudflare#readme) |
| `@cloudflare/workers-types` | 4.20251008.0 | MIT OR Apache-2.0 | Copyright (c) the MIT OR Apache-2.0 authors | [npm](https://www.npmjs.com/package/@cloudflare/workers-types) · [home](https://github.com/cloudflare/workerd) |
| `@corvu/drawer` | 0.2.4 | MIT | Copyright (c) 2023-2025 Jasmin Noetzli | [npm](https://www.npmjs.com/package/@corvu/drawer) · [home](https://corvu.dev) |
| `@dnd-kit/abstract` | 0.5.0 | MIT | Copyright (c) 2021, Claudéric Demers | [npm](https://www.npmjs.com/package/@dnd-kit/abstract) · [home](https://github.com/clauderic/dnd-kit) |
| `@dnd-kit/dom` | 0.5.0 | MIT | Copyright (c) 2021, Claudéric Demers | [npm](https://www.npmjs.com/package/@dnd-kit/dom) · [home](https://github.com/clauderic/dnd-kit) |
| `@dnd-kit/helpers` | 0.5.0 | MIT | Copyright (c) 2021, Claudéric Demers | [npm](https://www.npmjs.com/package/@dnd-kit/helpers) · [home](https://github.com/clauderic/dnd-kit) |
| `@dnd-kit/solid` | 0.5.0 | MIT | Copyright (c) 2021, Claudéric Demers | [npm](https://www.npmjs.com/package/@dnd-kit/solid) · [home](https://github.com/clauderic/dnd-kit) |
| `@effect/opentelemetry` | 4.0.0-beta.83 | MIT | Copyright (c) 2023 Effectful Technologies Inc | [npm](https://www.npmjs.com/package/@effect/opentelemetry) · [home](https://effect.website) |
| `@effect/platform-node` | 4.0.0-beta.83 | MIT | Copyright (c) 2023 Effectful Technologies Inc | [npm](https://www.npmjs.com/package/@effect/platform-node) · [home](https://effect.website) |
| `@effect/platform-node-shared` | 4.0.0-beta.83 | MIT | Copyright (c) 2023 Effectful Technologies Inc | [npm](https://www.npmjs.com/package/@effect/platform-node-shared) · [home](https://effect.website) |
| `@effect/sql-sqlite-bun` | 4.0.0-beta.83 | MIT | Copyright (c) 2023-present The Contributors | [npm](https://www.npmjs.com/package/@effect/sql-sqlite-bun) · [home](https://effect.website) |
| `@ff-labs/fff-bun` | 0.9.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@ff-labs/fff-bun) · [home](https://github.com/dmtrKovalenko/fff#readme) |
| `@fontsource/ibm-plex-mono` | 5.2.5 | OFL-1.1 | copyright statement(s). | [npm](https://www.npmjs.com/package/@fontsource/ibm-plex-mono) · [home](https://fontsource.org/fonts/ibm-plex-mono) |
| `@hono/standard-validator` | 0.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@hono/standard-validator) · [home](https://github.com/honojs/middleware) |
| `@ibm/plex` | 6.4.1 | OFL-1.1 | Copyright (c) the OFL-1.1 authors | [npm](https://www.npmjs.com/package/@ibm/plex) · [home](https://github.com/ibm/plex) |
| `@jsx-email/all` | 2.2.3 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/all) · [home](https://jsx.email/docs/components/all) |
| `@jsx-email/cli` | 1.4.3 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/cli) · [home](https://jsx.email/docs/core/cli) |
| `@jsx-email/render` | 1.1.1 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/render) · [home](https://jsx.email/docs/core/render) |
| `@kobalte/core` | 0.13.11 | MIT | Copyright (c) 2024 jer3m01 <jer3m01@jer3m01.com> | [npm](https://www.npmjs.com/package/@kobalte/core) · [home](https://github.com/kobaltedev/kobalte/tree/main/packages/core#readme) |
| `@lydell/node-pty` | 1.2.0-beta.12 | MIT | Copyright (c) 2026 Simon Lydell | [npm](https://www.npmjs.com/package/@lydell/node-pty) · [home](git://github.com/lydell/node-pty) |
| `@modelcontextprotocol/sdk` | 1.29.0 | MIT | Copyright (c) 2024 Anthropic, PBC | [npm](https://www.npmjs.com/package/@modelcontextprotocol/sdk) · [home](https://modelcontextprotocol.io) |
| `@npmcli/arborist` | 9.4.0 | ISC | Copyright npm, Inc. | [npm](https://www.npmjs.com/package/@npmcli/arborist) · [home](https://github.com/npm/cli) |
| `@npmcli/config` | 10.8.1 | ISC | Copyright (c) npm, Inc. | [npm](https://www.npmjs.com/package/@npmcli/config) · [home](https://github.com/npm/cli) |
| `@octokit/auth-app` | 8.0.1 | MIT | Copyright (c) 2019 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/auth-app) · [home](github:octokit/auth-app.js) |
| `@octokit/auth-oauth-device` | 8.0.3 | MIT | Copyright (c) 2021 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/auth-oauth-device) · [home](github:octokit/auth-oauth-device.js) |
| `@octokit/graphql` | 9.0.2 | MIT | Copyright (c) 2018 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/graphql) · [home](github:octokit/graphql.js) |
| `@octokit/rest` | 22.0.0 | MIT | Copyright (c) 2012 Cloud9 IDE, Inc. (Mike de Boer) | [npm](https://www.npmjs.com/package/@octokit/rest) · [home](github:octokit/rest.js) |
| `@openauthjs/openauth` | 0.0.0-20250322224806 | unknown | Copyright (c) the unknown authors | [npm](https://www.npmjs.com/package/@openauthjs/openauth) |
| `@openrouter/ai-sdk-provider` | 2.9.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@openrouter/ai-sdk-provider) · [home](https://github.com/OpenRouterTeam/ai-sdk-provider) |
| `@opentelemetry/api` | 1.9.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/api) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/api) |
| `@opentelemetry/api-logs` | 0.214.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/api-logs) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/experimental/packages/api-logs) |
| `@opentelemetry/context-async-hooks` | 2.6.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/context-async-hooks) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/packages/opentelemetry-context-async-hooks) |
| `@opentelemetry/exporter-trace-otlp-http` | 0.214.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/experimental/packages/exporter-trace-otlp-http) |
| `@opentelemetry/resources` | 2.6.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/resources) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/packages/opentelemetry-resources) |
| `@opentelemetry/sdk-logs` | 0.214.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/sdk-logs) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/experimental/packages/sdk-logs) |
| `@opentelemetry/sdk-metrics` | 2.6.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/sdk-metrics) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/packages/sdk-metrics) |
| `@opentelemetry/sdk-trace-base` | 2.6.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/sdk-trace-base) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/packages/opentelemetry-sdk-trace-base) |
| `@opentelemetry/sdk-trace-node` | 2.6.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/sdk-trace-node) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/packages/opentelemetry-sdk-trace-node) |
| `@opentui/core` | 0.4.5 | MIT | Copyright (c) 2025 opentui | [npm](https://www.npmjs.com/package/@opentui/core) · [home](https://github.com/anomalyco/opentui) |
| `@opentui/keymap` | 0.4.5 | MIT | Copyright (c) 2025 opentui | [npm](https://www.npmjs.com/package/@opentui/keymap) · [home](https://github.com/anomalyco/opentui) |
| `@opentui/solid` | 0.4.5 | MIT | Copyright (c) 2025 opentui | [npm](https://www.npmjs.com/package/@opentui/solid) · [home](https://github.com/anomalyco/opentui) |
| `@parcel/watcher` | 2.5.1 | MIT | Copyright (c) 2017-present Devon Govett | [npm](https://www.npmjs.com/package/@parcel/watcher) · [home](https://github.com/parcel-bundler/watcher) |
| `@pierre/diffs` | 1.2.10 | apache-2.0 | copyright owner that is granting the License. | [npm](https://www.npmjs.com/package/@pierre/diffs) |
| `@pierre/trees` | 1.0.0-beta.4 | apache-2.0 | copyright owner that is granting the License. | [npm](https://www.npmjs.com/package/@pierre/trees) |
| `@planetscale/database` | 1.19.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@planetscale/database) · [home](https://github.com/planetscale/database-js#readme) |
| `@playwright/mcp` | 0.0.83 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@playwright/mcp) · [home](https://playwright.dev) |
| `@sentry/solid` | 10.36.0 | MIT | Copyright (c) 2024 Functional Software, Inc. dba Sentry | [npm](https://www.npmjs.com/package/@sentry/solid) · [home](https://github.com/getsentry/sentry-javascript/tree/master/packages/solid) |
| `@shikijs/stream` | 4.2.0 | MIT | Copyright (c) 2021 Pine Wu | [npm](https://www.npmjs.com/package/@shikijs/stream) · [home](https://github.com/shikijs/shiki#readme) |
| `@shikijs/transformers` | 3.9.2 | MIT | Copyright (c) 2021 Pine Wu | [npm](https://www.npmjs.com/package/@shikijs/transformers) · [home](https://github.com/shikijs/shiki#readme) |
| `@silvia-odwyer/photon-node` | 0.3.4 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@silvia-odwyer/photon-node) · [home](https://silvia-odwyer.github.io/photon/) |
| `@slack/bolt` | 3.22.0 | MIT | Copyright (c) 2016-2018 Robots & Pencils | [npm](https://www.npmjs.com/package/@slack/bolt) · [home](https://slack.dev/bolt-js) |
| `@smithy/eventstream-codec` | 4.2.7 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/eventstream-codec) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/eventstream-codec) |
| `@smithy/util-utf8` | 4.2.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/util-utf8) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/util-utf8) |
| `@solid-primitives/active-element` | 2.1.3 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/active-element) · [home](https://primitives.solidjs.community/package/active-element) |
| `@solid-primitives/audio` | 1.4.2 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/audio) · [home](https://primitives.solidjs.community/package/audio) |
| `@solid-primitives/bounds` | 0.1.3 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/bounds) · [home](https://primitives.solidjs.community/package/bounds) |
| `@solid-primitives/event-bus` | 1.1.2 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/event-bus) · [home](https://primitives.solidjs.community/package/event-bus) |
| `@solid-primitives/event-listener` | 2.4.5 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/event-listener) · [home](https://primitives.solidjs.community/package/event-listener) |
| `@solid-primitives/i18n` | 2.2.1 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/i18n) · [home](https://primitives.solidjs.community/package/i18n) |
| `@solid-primitives/media` | 2.3.3 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/media) · [home](https://primitives.solidjs.community/package/media) |
| `@solid-primitives/resize-observer` | 2.1.5 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/resize-observer) · [home](https://primitives.solidjs.community/package/resize-observer) |
| `@solid-primitives/scheduled` | 1.5.3 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/scheduled) · [home](https://primitives.solidjs.community/package/scheduled) |
| `@solid-primitives/scroll` | 2.1.3 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/scroll) · [home](https://primitives.solidjs.community/package/scroll) |
| `@solid-primitives/storage` | 4.3.3 | MIT | Copyright (c) 2021 Solid Core Team | [npm](https://www.npmjs.com/package/@solid-primitives/storage) · [home](https://primitives.solidjs.community/package/storage) |
| `@solid-primitives/timer` | 1.4.4 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/timer) · [home](https://primitives.solidjs.community/package/timer) |
| `@solid-primitives/websocket` | 1.3.1 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/websocket) · [home](https://primitives.solidjs.community/package/websocket) |
| `@solidjs/meta` | 0.29.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@solidjs/meta) · [home](https://github.com/solidjs/solid-meta) |
| `@solidjs/router` | 0.15.4 | MIT | Copyright (c) 2020-2022 Ryan Carniato | [npm](https://www.npmjs.com/package/@solidjs/router) · [home](https://github.com/solidjs/solid-router#readme) |
| `@solidjs/start` | 1.3.2 | MIT | Copyright (c) 2021 Ryan Carniato | [npm](https://www.npmjs.com/package/@solidjs/start) · [home](https://start.solidjs.com/) |
| `@standard-schema/spec` | 1.0.0 | MIT | Copyright (c) 2024 Colin McDonnell | [npm](https://www.npmjs.com/package/@standard-schema/spec) · [home](https://standardschema.dev) |
| `@stripe/stripe-js` | 8.6.1 | MIT | Copyright (c) 2017 Stripe | [npm](https://www.npmjs.com/package/@stripe/stripe-js) · [home](https://stripe.com/docs/js) |
| `@tanstack/solid-query` | 5.91.4 | MIT | Copyright (c) 2021-present Tanner Linsley | [npm](https://www.npmjs.com/package/@tanstack/solid-query) · [home](https://tanstack.com/query) |
| `@tanstack/solid-virtual` | 3.13.32 | MIT | Copyright (c) 2021-present Tanner Linsley | [npm](https://www.npmjs.com/package/@tanstack/solid-virtual) · [home](https://tanstack.com/virtual) |
| `@thisbeyond/solid-dnd` | 0.7.5 | MIT | Copyright (c) 2021 Martin Pengelly-Phillips | [npm](https://www.npmjs.com/package/@thisbeyond/solid-dnd) · [home](https://github.com/thisbeyond/solid-dnd#readme) |
| `@tsconfig/bun` | 1.0.11 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@tsconfig/bun) · [home](https://github.com/tsconfig/bases) |
| `@types/luxon` | 3.7.1 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/luxon) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/luxon) |
| `@types/react` | 18.0.25 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/react) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/react) |
| `@types/ws` | 8.18.1 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/ws) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/ws) |
| `@upstash/redis` | 1.38.0 | MIT | Copyright (c) 2021 Upstash, Inc. | [npm](https://www.npmjs.com/package/@upstash/redis) · [home](https://github.com/upstash/upstash-redis#readme) |
| `@wonderwhy-er/desktop-commander` | unresolved | unknown | Copyright (c) the package authors | [npm](https://www.npmjs.com/package/@wonderwhy-er/desktop-commander) |
| `@xenova/transformers` | 2.17.2 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@xenova/transformers) · [home](https://github.com/xenova/transformers.js#readme) |
| `@zip.js/zip.js` | 2.7.62 | BSD-3-Clause | Copyright (c) 2023, Gildas Lormeau | [npm](https://www.npmjs.com/package/@zip.js/zip.js) · [home](https://gildas-lormeau.github.io/zip.js) |
| `@zyraxon/ecosystem` | 20.10.0 | unknown | Copyright (c) the unknown authors | [npm](https://www.npmjs.com/package/@zyraxon/ecosystem) |
| `acorn` | 8.15.0 | MIT | Copyright (C) 2012-2022 by various contributors (see AUTHORS) | [npm](https://www.npmjs.com/package/acorn) · [home](https://github.com/acornjs/acorn) |
| `ai` | 6.0.168 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/ai) · [home](https://ai-sdk.dev/docs) |
| `ai-gateway-provider` | 3.1.2 | MIT | Copyright (c) 2025 Cloudflare, Inc. | [npm](https://www.npmjs.com/package/ai-gateway-provider) · [home](https://developers.cloudflare.com/ai-gateway/integrations/vercel-ai-sdk/) |
| `astro` | 5.7.13 | MIT | Copyright (c) 2021 Fred K. Schott | [npm](https://www.npmjs.com/package/astro) · [home](https://astro.build) |
| `aws4fetch` | 1.0.20 | MIT | Copyright 2018 Michael Hart (michael.hart.au@gmail.com) | [npm](https://www.npmjs.com/package/aws4fetch) · [home](https://github.com/mhart/aws4fetch) |
| `bonjour-service` | 1.3.0 | MIT | Copyright (https://github.com/onlxltd/bonjour-service) (c) 2021 ON LX Limited | [npm](https://www.npmjs.com/package/bonjour-service) · [home](https://github.com/onlxltd/bonjour-service) |
| `bun-pty` | 0.4.8 | MIT | Copyright (c) 2025 Dilip Thapa | [npm](https://www.npmjs.com/package/bun-pty) · [home](https://github.com/sursaone/bun-pty#readme) |
| `chart.js` | 4.5.1 | MIT | Copyright (c) 2014-2024 Chart.js Contributors | [npm](https://www.npmjs.com/package/chart.js) · [home](https://www.chartjs.org) |
| `chokidar` | 4.0.3 | MIT | Copyright (c) 2012 Paul Miller (https://paulmillr.com), Elan Shanker | [npm](https://www.npmjs.com/package/chokidar) · [home](https://github.com/paulmillr/chokidar) |
| `chromium-bidi` | 159.0.8129-0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/chromium-bidi) · [home](https://github.com/GoogleChromeLabs/chromium-bidi) |
| `clipboardy` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/clipboardy) · [home](sindresorhus/clipboardy) |
| `cross-spawn` | 7.0.6 | MIT | Copyright (c) 2018 Made With MOXY Lda <hello@moxy.studio> | [npm](https://www.npmjs.com/package/cross-spawn) · [home](https://github.com/moxystudio/node-cross-spawn) |
| `d3-geo` | 3.1.1 | ISC | Copyright 2010-2024 Mike Bostock | [npm](https://www.npmjs.com/package/d3-geo) · [home](https://d3js.org/d3-geo/) |
| `d3-scale` | 4.0.2 | ISC | Copyright 2010-2021 Mike Bostock | [npm](https://www.npmjs.com/package/d3-scale) · [home](https://d3js.org/d3-scale/) |
| `decimal.js` | 10.5.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/decimal.js) · [home](https://github.com/MikeMcl/decimal.js) |
| `diff` | 8.0.2 | BSD-3-Clause | Copyright (c) 2009-2015, Kevin Decker <kpdecker@gmail.com> | [npm](https://www.npmjs.com/package/diff) · [home](git://github.com/kpdecker/jsdiff) |
| `dompurify` | 3.3.1 | (MPL-2.0 OR Apache-2.0) | Copyright 2025 Dr.-Ing. Mario Heiderich, Cure53 | [npm](https://www.npmjs.com/package/dompurify) · [home](https://github.com/cure53/DOMPurify) |
| `drizzle-orm` | 1.0.0-rc.2 | Apache-2.0 | Copyright (c) the Apache-2.0 authors | [npm](https://www.npmjs.com/package/drizzle-orm) · [home](https://orm.drizzle.team) |
| `effect` | 4.0.0-beta.83 | MIT | Copyright (c) 2023 Effectful Technologies Inc | [npm](https://www.npmjs.com/package/effect) · [home](https://effect.website) |
| `electron-context-menu` | 4.1.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/electron-context-menu) · [home](sindresorhus/electron-context-menu) |
| `electron-log` | 5.4.4 | MIT | Copyright (c) 2016 Alexey Prokhorov | [npm](https://www.npmjs.com/package/electron-log) · [home](https://github.com/megahertz/electron-log#readme) |
| `electron-store` | 11.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/electron-store) · [home](sindresorhus/electron-store) |
| `electron-updater` | 6.8.9 | MIT | Copyright (c) 2015 Loopline Systems | [npm](https://www.npmjs.com/package/electron-updater) · [home](https://github.com/electron-userland/electron-builder) |
| `electron-window-state` | 5.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/electron-window-state) · [home](mawie81/electron-window-state) |
| `entities` | 7.0.1 | BSD-2-Clause | Copyright (c) Felix Böhm | [npm](https://www.npmjs.com/package/entities) · [home](https://github.com/fb55/entities) |
| `flag-icons` | 7.5.0 | MIT | Copyright (c) 2013 Panayiotis Lipiridis | [npm](https://www.npmjs.com/package/flag-icons) · [home](https://github.com/lipis/flag-icons) |
| `fuzzysort` | 3.1.0 | MIT | Copyright (c) 2018 Stephen Kamenar | [npm](https://www.npmjs.com/package/fuzzysort) · [home](https://github.com/farzher/fuzzysort) |
| `ghostty-web` | 0.3.0 | MIT | Copyright (c) 2025 Coder | [npm](https://www.npmjs.com/package/ghostty-web) · [home](https://github.com/coder/ghostty-web#readme) |
| `gitlab-ai-provider` | 6.11.1 | MIT | Copyright (c) 2011-present GitLab Inc. | [npm](https://www.npmjs.com/package/gitlab-ai-provider) · [home](https://gitlab.com/vglafirov/gitlab-ai-provider#readme) |
| `glob` | 14.0.3 | BlueOak-1.0.0 | copyright in it. | [npm](https://www.npmjs.com/package/glob) · [home](git@github.com:isaacs/node-glob) |
| `google-auth-library` | 10.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/google-auth-library) · [home](googleapis/google-auth-library-nodejs) |
| `gray-matter` | 4.0.3 | MIT | Copyright (c) 2014-2018, Jon Schlinkert. | [npm](https://www.npmjs.com/package/gray-matter) · [home](https://github.com/jonschlinkert/gray-matter) |
| `heap-snapshot-toolkit` | 1.1.3 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/heap-snapshot-toolkit) · [home](https://github.com/nolanlawson/heap-snapshot-toolkit#readme) |
| `hono` | 4.10.7 | MIT | Copyright (c) 2021 - present, Yusuke Wada and Hono contributors | [npm](https://www.npmjs.com/package/hono) · [home](https://hono.dev) |
| `hono-openapi` | 1.1.2 | MIT | Copyright (c) 2024 Rhinobase | [npm](https://www.npmjs.com/package/hono-openapi) · [home](https://github.com/rhinobase/hono-openapi) |
| `htmlparser2` | 8.0.2 | MIT | Copyright 2010, 2011, Chris Winberry <chris@winberry.net>. All rights reserved. | [npm](https://www.npmjs.com/package/htmlparser2) · [home](git://github.com/fb55/htmlparser2) |
| `i18n-iso-countries` | 7.14.0 | MIT | Copyright (c) 2016 widdix GmbH | [npm](https://www.npmjs.com/package/i18n-iso-countries) · [home](https://github.com/michaelwittig/node-i18n-iso-countries) |
| `ignore` | 7.0.5 | MIT | Copyright (c) 2013 Kael Zhang <i@kael.me>, contributors | [npm](https://www.npmjs.com/package/ignore) · [home](git@github.com:kaelzhang/node-ignore) |
| `immer` | 11.1.4 | MIT | Copyright (c) 2017 Michel Weststrate | [npm](https://www.npmjs.com/package/immer) · [home](https://github.com/immerjs/immer#readme) |
| `jarvis-browser-core` | unresolved | unknown | Copyright (c) the package authors | [npm](https://www.npmjs.com/package/jarvis-browser-core) |
| `jose` | 6.0.11 | MIT | Copyright (c) 2018 Filip Skokan | [npm](https://www.npmjs.com/package/jose) · [home](https://github.com/panva/jose) |
| `js-base64` | 3.7.7 | BSD-3-Clause | Copyright (c) 2014, Dan Kogai | [npm](https://www.npmjs.com/package/js-base64) · [home](https://github.com/dankogai/js-base64) |
| `jsonc-parser` | 3.3.1 | MIT | Copyright (c) Microsoft | [npm](https://www.npmjs.com/package/jsonc-parser) · [home](https://github.com/microsoft/node-jsonc-parser) |
| `katex` | 0.16.27 | MIT | Copyright (c) 2013-2020 Khan Academy and other contributors | [npm](https://www.npmjs.com/package/katex) · [home](https://katex.org) |
| `lang-map` | 0.4.0 | MIT | Copyright (c) 2014-2015, Jon Schlinkert. | [npm](https://www.npmjs.com/package/lang-map) · [home](https://github.com/jonschlinkert/lang-map) |
| `luxon` | 3.6.1 | MIT | Copyright 2019 JS Foundation and other contributors | [npm](https://www.npmjs.com/package/luxon) · [home](https://github.com/moment/luxon) |
| `marked` | 17.0.6 | MIT | Copyright (c) 2018+, MarkedJS (https://github.com/markedjs/) | [npm](https://www.npmjs.com/package/marked) · [home](https://marked.js.org) |
| `marked-katex-extension` | 5.1.6 | MIT | Copyright (c) 2021 @markedjs | [npm](https://www.npmjs.com/package/marked-katex-extension) · [home](https://github.com/UziTech/marked-katex-extension#readme) |
| `marked-shiki` | 1.2.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/marked-shiki) · [home](https://github.com/bent10/marked-extensions/tree/main/packages/shiki) |
| `mime-types` | 3.0.2 | MIT | Copyright (c) 2014 Jonathan Ong <me@jongleberry.com> | [npm](https://www.npmjs.com/package/mime-types) · [home](jshttp/mime-types) |
| `minimatch` | 10.2.5 | BlueOak-1.0.0 | copyright in it. | [npm](https://www.npmjs.com/package/minimatch) · [home](git@github.com:isaacs/minimatch) |
| `monaco-editor` | 0.57.0 | MIT | Copyright (c) 2016 - present Microsoft Corporation | [npm](https://www.npmjs.com/package/monaco-editor) · [home](https://github.com/microsoft/monaco-editor) |
| `morphdom` | 2.7.8 | MIT | Copyright (c) Patrick Steele-Idem <pnidem@gmail.com> (psteeleidem.com) | [npm](https://www.npmjs.com/package/morphdom) · [home](https://github.com/patrick-steele-idem/morphdom) |
| `motion` | 12.34.5 | MIT | Copyright (c) 2024 [Motion](https://motion.dev) B.V. | [npm](https://www.npmjs.com/package/motion) · [home](https://github.com/motiondivision/motion) |
| `motion-dom` | 12.34.3 | MIT | Copyright (c) 2024 [Motion](https://motion.dev) B.V. | [npm](https://www.npmjs.com/package/motion-dom) · [home](https://github.com/motiondivision/motion) |
| `motion-utils` | 12.29.2 | MIT | Copyright (c) 2024 [Motion](https://motion.dev) B.V. | [npm](https://www.npmjs.com/package/motion-utils) · [home](https://github.com/motiondivision/motion) |
| `msedge-tts` | 2.0.7 | MIT | Copyright (c) 2023 Migushthe2nd | [npm](https://www.npmjs.com/package/msedge-tts) · [home](https://github.com/Migushthe2nd/MsEdgeTTS) |
| `nitro` | 3.0.1-alpha.1 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> and Nitro contributors | [npm](https://www.npmjs.com/package/nitro) · [home](https://nitro.build) |
| `npm-package-arg` | 13.0.2 | ISC | Copyright (c) npm, Inc. | [npm](https://www.npmjs.com/package/npm-package-arg) · [home](https://github.com/npm/npm-package-arg) |
| `opentui-spinner` | 0.0.7 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/opentui-spinner) · [home](https://github.com/msmps/opentui-spinner) |
| `pacote` | 21.5.1 | ISC | Copyright (c) Isaac Z. Schlueter, Kat Marchán, npm, Inc., and Contributors | [npm](https://www.npmjs.com/package/pacote) · [home](https://github.com/npm/pacote) |
| `partial-json` | 0.1.7 | MIT | Copyright (c) 2023 Promplate Dev Team | [npm](https://www.npmjs.com/package/partial-json) · [home](https://promplate.dev/partial-json-parser) |
| `peerjs` | 1.5.5 | MIT | Copyright (c) 2015 Michelle Bu and Eric Zhang, http://peerjs.com | [npm](https://www.npmjs.com/package/peerjs) · [home](https://peerjs.com) |
| `playwright` | 1.64.0-alpha-1790635538000 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/playwright) · [home](https://playwright.dev) |
| `playwright-core` | 1.64.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/playwright-core) · [home](https://playwright.dev) |
| `postgres` | 3.4.7 | Unlicense | Copyright (c) the Unlicense authors | [npm](https://www.npmjs.com/package/postgres) · [home](https://github.com/porsager/postgres) |
| `prettier` | 3.9.10 | MIT | Copyright © James Long and contributors | [npm](https://www.npmjs.com/package/prettier) · [home](https://prettier.io) |
| `react` | 18.2.0 | MIT | Copyright (c) Facebook, Inc. and its affiliates. | [npm](https://www.npmjs.com/package/react) · [home](https://reactjs.org/) |
| `rehype-autolink-headings` | 7.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/rehype-autolink-headings) · [home](rehypejs/rehype-autolink-headings) |
| `remeda` | 2.26.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/remeda) · [home](https://remedajs.com/) |
| `remend` | 1.3.0 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/remend) · [home](https://streamdown.ai/docs/termination) |
| `semver` | 7.8.5 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/semver) · [home](https://github.com/npm/node-semver) |
| `shiki` | 4.2.0 | MIT | Copyright (c) 2021 Pine Wu | [npm](https://www.npmjs.com/package/shiki) · [home](https://github.com/shikijs/shiki#readme) |
| `solid-js` | 1.9.10 | MIT | Copyright (c) 2016-2025 Ryan Carniato | [npm](https://www.npmjs.com/package/solid-js) · [home](https://solidjs.com) |
| `solid-list` | 0.3.0 | MIT | Copyright (c) 2023-2024 Jasmin Noetzli | [npm](https://www.npmjs.com/package/solid-list) · [home](https://corvu.dev/docs/utilities/list) |
| `solid-presence` | 0.2.0 | MIT | Copyright (c) 2023-2025 Jasmin Noetzli | [npm](https://www.npmjs.com/package/solid-presence) · [home](https://corvu.dev/docs/utilities/presence) |
| `solid-stripe` | 0.8.1 | MIT | Copyright (c) 2022 Robert Soriano | [npm](https://www.npmjs.com/package/solid-stripe) · [home](https://github.com/wobsoriano/solid-stripe#readme) |
| `sql.js` | 1.14.1 | MIT | Copyright (c) 2017 sql.js authors (see AUTHORS) | [npm](https://www.npmjs.com/package/sql.js) · [home](http://github.com/sql-js/sql.js) |
| `sst` | 4.17.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/sst) · [home](https://github.com/anomalyco/sst) |
| `stripe` | 18.0.0 | MIT | Copyright (C) 2011 Ask Bjørn Hansen | [npm](https://www.npmjs.com/package/stripe) · [home](https://github.com/stripe/stripe-node) |
| `tailwindcss` | 4.1.11 | MIT | Copyright (c) Tailwind Labs, Inc. | [npm](https://www.npmjs.com/package/tailwindcss) · [home](https://tailwindcss.com) |
| `toolbeam-docs-theme` | 0.4.8 | MIT | Copyright (c) 2025 SST | [npm](https://www.npmjs.com/package/toolbeam-docs-theme) |
| `topojson-client` | 3.1.0 | ISC | Copyright 2012-2019 Michael Bostock | [npm](https://www.npmjs.com/package/topojson-client) · [home](https://github.com/topojson/topojson-client) |
| `tree-sitter-bash` | 0.25.0 | MIT | Copyright (c) 2017 Max Brunsfeld | [npm](https://www.npmjs.com/package/tree-sitter-bash) · [home](https://github.com/tree-sitter/tree-sitter-bash) |
| `tree-sitter-powershell` | 0.25.10 | MIT | Copyright (c) 2023 Airbus CERT | [npm](https://www.npmjs.com/package/tree-sitter-powershell) |
| `turndown` | 7.2.0 | MIT | Copyright (c) 2017 Dom Christie | [npm](https://www.npmjs.com/package/turndown) · [home](https://github.com/mixmark-io/turndown) |
| `typescript` | 6.0.3 | Apache-2.0 | Copyright (c) the Apache-2.0 authors | [npm](https://www.npmjs.com/package/typescript) · [home](https://www.typescriptlang.org/) |
| `venice-ai-sdk-provider` | 2.1.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/venice-ai-sdk-provider) · [home](https://github.com/dpuyosa/venice-ai-sdk-provider) |
| `vite` | 7.1.4 | MIT | Copyright (c) 2019-present, VoidZero Inc. and Vite contributors | [npm](https://www.npmjs.com/package/vite) · [home](https://vite.dev) |
| `vscode-jsonrpc` | 8.2.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/vscode-jsonrpc) · [home](https://github.com/Microsoft/vscode-languageserver-node) |
| `vscode-languageserver-types` | 3.17.5 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/vscode-languageserver-types) · [home](https://github.com/Microsoft/vscode-languageserver-node) |
| `web-tree-sitter` | 0.25.10 | MIT | Copyright (c) 2018-2024 Max Brunsfeld | [npm](https://www.npmjs.com/package/web-tree-sitter) · [home](https://github.com/tree-sitter/tree-sitter) |
| `which` | 6.0.1 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/which) · [home](https://github.com/npm/node-which) |
| `world-atlas` | 2.0.2 | ISC | Copyright 2013-2019 Michael Bostock | [npm](https://www.npmjs.com/package/world-atlas) · [home](https://github.com/topojson/world-atlas) |
| `ws` | 8.21.3 | MIT | Copyright (c) 2011 Einar Otto Stangvik <einaros@gmail.com> | [npm](https://www.npmjs.com/package/ws) · [home](https://github.com/websockets/ws) |
| `xdg-basedir` | 5.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/xdg-basedir) · [home](sindresorhus/xdg-basedir) |
| `yargs` | 18.0.0 | MIT | Copyright 2010 James Halliday (mail@substack.net); Modified work Copyright 2014 Contributors (ben@npmjs.com) | [npm](https://www.npmjs.com/package/yargs) · [home](https://yargs.js.org/) |
| `zod` | 4.1.8 | MIT | Copyright (c) 2025 Colin McDonnell | [npm](https://www.npmjs.com/package/zod) · [home](https://zod.dev) |
