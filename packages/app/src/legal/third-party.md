# Third-party notices

ZYRAXON AI is built on its own code first. The libraries below are the third-party packages that are **still** in the build. Each one stays under its own licence, and each copyright belongs to its authors.

This file is generated from the dependency graph by `bun scripts/notices.ts`. It covers the whole **runtime closure**: every third-party package a workspace package declares, plus everything those packages pull in, because a declared dependency drags its own dependencies into a shipped build. Listing only the first level understated the footprint by a factor of seven. Build-only tooling (test runners, bundlers, linters) is not listed because it never ships. Own packages (`@zyraxon-ai/own-*`) are our code and are listed in [`OWN-LIBRARIES.md`](OWN-LIBRARIES.md) instead.

As more of the stack becomes ours (see [`docs/OWN-STACK.md`](docs/OWN-STACK.md)), those packages are **removed from this file**. When it is empty, ZYRAXON has no third-party runtime code left.

Third-party packages remaining: **1432**

| Package | Version | Licence | Copyright | Official link |
|---|---|---|---|---|
| `@actions/core` | 1.11.1 | MIT | Copyright 2019 GitHub | [npm](https://www.npmjs.com/package/@actions/core) · [home](https://github.com/actions/toolkit/tree/main/packages/core) |
| `@actions/exec` | 1.1.1 | MIT | Copyright 2019 GitHub | [npm](https://www.npmjs.com/package/@actions/exec) · [home](https://github.com/actions/toolkit/tree/main/packages/exec) |
| `@actions/github` | 6.0.1 | MIT | Copyright 2019 GitHub | [npm](https://www.npmjs.com/package/@actions/github) · [home](https://github.com/actions/toolkit/tree/main/packages/github) |
| `@actions/http-client` | 4.0.1 | MIT | Copyright (c) GitHub, Inc. | [npm](https://www.npmjs.com/package/@actions/http-client) · [home](https://github.com/actions/toolkit/tree/main/packages/http-client) |
| `@actions/io` | 1.1.3 | MIT | Copyright 2019 GitHub | [npm](https://www.npmjs.com/package/@actions/io) · [home](https://github.com/actions/toolkit/tree/main/packages/io) |
| `@adobe/css-tools` | 4.5.0 | MIT | Copyright (c) 2012 TJ Holowaychuk <tj@vision-media.ca> | [npm](https://www.npmjs.com/package/@adobe/css-tools) · [home](https://github.com/adobe/css-tools) |
| `@agentclientprotocol/sdk` | 0.21.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@agentclientprotocol/sdk) · [home](https://github.com/agentclientprotocol/typescript-sdk#readme) |
| `@ai-sdk/alibaba` | 1.0.17 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/alibaba) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/amazon-bedrock` | 4.0.112 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/amazon-bedrock) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/anthropic` | 3.0.82 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/anthropic) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/azure` | 3.0.88 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/azure) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/cerebras` | 2.0.41 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/cerebras) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/cohere` | 3.0.27 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/cohere) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/deepinfra` | 2.0.41 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/deepinfra) · [home](https://ai-sdk.dev/docs) |
| `@ai-sdk/deepseek` | 2.0.47 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/@ai-sdk/deepseek) · [home](https://ai-sdk.dev/docs) |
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
| `@anthropic-ai/sdk` | 0.71.2 | MIT | Copyright 2023 Anthropic, PBC. | [npm](https://www.npmjs.com/package/@anthropic-ai/sdk) · [home](github:anthropics/anthropic-sdk-typescript) |
| `@anycable/core` | 0.9.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@anycable/core) · [home](https://anycable.io/) |
| `@astrojs/cloudflare` | 12.6.3 | MIT | Copyright (c) 2021 Fred K. Schott | [npm](https://www.npmjs.com/package/@astrojs/cloudflare) · [home](https://docs.astro.build/en/guides/integrations-guide/cloudflare/) |
| `@astrojs/compiler` | 2.13.1 | MIT | Copyright (c) 2021 [Astro contributors](https://github.com/withastro/compiler/graphs/contributors) | [npm](https://www.npmjs.com/package/@astrojs/compiler) · [home](https://astro.build) |
| `@astrojs/internal-helpers` | 0.7.1 | MIT | Copyright (c) 2021 Fred K. Schott | [npm](https://www.npmjs.com/package/@astrojs/internal-helpers) · [home](https://github.com/withastro/astro) |
| `@astrojs/markdown-remark` | 6.3.1 | MIT | Copyright (c) 2021 Fred K. Schott | [npm](https://www.npmjs.com/package/@astrojs/markdown-remark) · [home](https://astro.build) |
| `@astrojs/mdx` | 4.3.14 | MIT | Copyright (c) 2021 Fred K. Schott | [npm](https://www.npmjs.com/package/@astrojs/mdx) · [home](https://docs.astro.build/en/guides/integrations-guide/mdx/) |
| `@astrojs/prism` | 3.2.0 | MIT | Copyright (c) 2021 Fred K. Schott | [npm](https://www.npmjs.com/package/@astrojs/prism) · [home](https://docs.astro.build/en/reference/api-reference/#prism-) |
| `@astrojs/sitemap` | 3.7.3 | MIT | Copyright (c) 2021 Fred K. Schott | [npm](https://www.npmjs.com/package/@astrojs/sitemap) · [home](https://docs.astro.build/en/guides/integrations-guide/sitemap/) |
| `@astrojs/solid-js` | 5.1.0 | MIT | Copyright (c) 2021 Fred K. Schott | [npm](https://www.npmjs.com/package/@astrojs/solid-js) · [home](https://docs.astro.build/en/guides/integrations-guide/solid-js/) |
| `@astrojs/starlight` | 0.34.3 | MIT | Copyright (c) 2023 [Astro contributors](https://github.com/withastro/starlight/graphs/contributors) | [npm](https://www.npmjs.com/package/@astrojs/starlight) · [home](https://starlight.astro.build) |
| `@astrojs/telemetry` | 3.2.1 | MIT | Copyright (c) 2021 Fred K. Schott | [npm](https://www.npmjs.com/package/@astrojs/telemetry) · [home](https://astro.build) |
| `@astrojs/underscore-redirects` | 1.0.0 | MIT | Copyright (c) 2021 Fred K. Schott | [npm](https://www.npmjs.com/package/@astrojs/underscore-redirects) · [home](https://github.com/withastro/astro) |
| `@aws-crypto/crc32` | 5.2.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-crypto/crc32) · [home](https://github.com/aws/aws-sdk-js-crypto-helpers/tree/master/packages/crc32) |
| `@aws-crypto/sha256-browser` | 5.2.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-crypto/sha256-browser) · [home](https://github.com/aws/aws-sdk-js-crypto-helpers/tree/master/packages/sha256-browser) |
| `@aws-crypto/sha256-js` | 5.2.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-crypto/sha256-js) · [home](https://github.com/aws/aws-sdk-js-crypto-helpers/tree/master/packages/sha256-js) |
| `@aws-crypto/supports-web-crypto` | 5.2.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-crypto/supports-web-crypto) · [home](https://github.com/aws/aws-sdk-js-crypto-helpers/tree/master/packages/supports-web-crypto) |
| `@aws-crypto/util` | 5.2.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-crypto/util) · [home](https://github.com/aws/aws-sdk-js-crypto-helpers/tree/master/packages/util) |
| `@aws-sdk/checksums` | 3.1001.5 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/checksums) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/checksums) |
| `@aws-sdk/client-athena` | 3.933.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/client-athena) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/clients/client-athena) |
| `@aws-sdk/client-cognito-identity` | 3.1057.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/client-cognito-identity) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/clients/client-cognito-identity) |
| `@aws-sdk/client-firehose` | 3.933.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/client-firehose) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/clients/client-firehose) |
| `@aws-sdk/client-lambda` | 3.1110.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/client-lambda) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/clients/client-lambda) |
| `@aws-sdk/client-s3` | 3.1156.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/client-s3) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/clients/client-s3) |
| `@aws-sdk/client-sts` | 3.782.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/client-sts) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/clients/client-sts) |
| `@aws-sdk/core` | 3.978.5 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/core) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/core) |
| `@aws-sdk/credential-provider-cognito-identity` | 3.972.67 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/credential-provider-cognito-identity) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-cognito-identity) |
| `@aws-sdk/credential-provider-env` | 3.972.68 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/credential-provider-env) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-env) |
| `@aws-sdk/credential-provider-http` | 3.972.70 | Apache-2.0 | Copyright (c) the Apache-2.0 authors | [npm](https://www.npmjs.com/package/@aws-sdk/credential-provider-http) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-http) |
| `@aws-sdk/credential-provider-ini` | 3.973.13 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/credential-provider-ini) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-ini) |
| `@aws-sdk/credential-provider-login` | 3.972.75 | Apache-2.0 | Copyright (c) the Apache-2.0 authors | [npm](https://www.npmjs.com/package/@aws-sdk/credential-provider-login) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-login) |
| `@aws-sdk/credential-provider-node` | 3.972.88 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/credential-provider-node) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-node) |
| `@aws-sdk/credential-provider-process` | 3.972.68 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/credential-provider-process) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-process) |
| `@aws-sdk/credential-provider-sso` | 3.973.12 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/credential-provider-sso) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-sso) |
| `@aws-sdk/credential-provider-web-identity` | 3.972.74 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/credential-provider-web-identity) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/credential-provider-web-identity) |
| `@aws-sdk/credential-providers` | 3.1057.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/credential-providers) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages/credential-providers) |
| `@aws-sdk/middleware-host-header` | 3.775.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/middleware-host-header) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages/middleware-host-header) |
| `@aws-sdk/middleware-logger` | 3.775.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/middleware-logger) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages/middleware-logger) |
| `@aws-sdk/middleware-recursion-detection` | 3.775.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/middleware-recursion-detection) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages/middleware-recursion-detection) |
| `@aws-sdk/middleware-sdk-s3` | 3.972.81 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/middleware-sdk-s3) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/middleware-sdk-s3) |
| `@aws-sdk/middleware-user-agent` | 3.782.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/middleware-user-agent) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages/middleware-user-agent) |
| `@aws-sdk/nested-clients` | 3.997.42 | Apache-2.0 | Copyright (c) the Apache-2.0 authors | [npm](https://www.npmjs.com/package/@aws-sdk/nested-clients) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages/nested-clients) |
| `@aws-sdk/region-config-resolver` | 3.775.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/region-config-resolver) · [home](https://github.com/awslabs/smithy-typescript/tree/main/packages/region-config-resolver) |
| `@aws-sdk/signature-v4-multi-region` | 3.996.49 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/signature-v4-multi-region) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages/signature-v4-multi-region) |
| `@aws-sdk/token-providers` | 3.1108.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/token-providers) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages/token-providers) |
| `@aws-sdk/types` | 3.975.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/types) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/types) |
| `@aws-sdk/util-endpoints` | 3.782.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/util-endpoints) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages/util-endpoints) |
| `@aws-sdk/util-locate-window` | 3.965.9 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/util-locate-window) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/util-locate-window) |
| `@aws-sdk/util-user-agent-browser` | 3.775.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/util-user-agent-browser) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages/util-user-agent-browser) |
| `@aws-sdk/util-user-agent-node` | 3.782.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/util-user-agent-node) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages/util-user-agent-node) |
| `@aws-sdk/xml-builder` | 3.972.41 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws-sdk/xml-builder) · [home](https://github.com/aws/aws-sdk-js-v3/tree/main/packages-internal/xml-builder) |
| `@aws/durable-execution-sdk-js` | 1.0.2 | Apache-2.0 | Copyright (c) the Apache-2.0 authors | [npm](https://www.npmjs.com/package/@aws/durable-execution-sdk-js) · [home](https://github.com/aws/aws-durable-execution-sdk-js/tree/main/packages/aws-durable-execution-sdk-js) |
| `@aws/lambda-invoke-store` | 0.3.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@aws/lambda-invoke-store) · [home](https://github.com/awslabs/aws-lambda-invoke-store) |
| `@babel/code-frame` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/code-frame) · [home](https://babel.dev/docs/en/next/babel-code-frame) |
| `@babel/compat-data` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/compat-data) · [home](https://github.com/babel/babel) |
| `@babel/core` | 7.28.4 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/core) · [home](https://babel.dev/docs/en/next/babel-core) |
| `@babel/generator` | 7.29.8 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/generator) · [home](https://babel.dev/docs/en/next/babel-generator) |
| `@babel/helper-annotate-as-pure` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/helper-annotate-as-pure) · [home](https://babel.dev/docs/en/next/babel-helper-annotate-as-pure) |
| `@babel/helper-compilation-targets` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/helper-compilation-targets) · [home](https://github.com/babel/babel) |
| `@babel/helper-create-class-features-plugin` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/helper-create-class-features-plugin) · [home](https://github.com/babel/babel) |
| `@babel/helper-globals` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/helper-globals) · [home](https://github.com/babel/babel) |
| `@babel/helper-member-expression-to-functions` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/helper-member-expression-to-functions) · [home](https://babel.dev/docs/en/next/babel-helper-member-expression-to-functions) |
| `@babel/helper-module-imports` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/helper-module-imports) · [home](https://babel.dev/docs/en/next/babel-helper-module-imports) |
| `@babel/helper-module-transforms` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/helper-module-transforms) · [home](https://babel.dev/docs/en/next/babel-helper-module-transforms) |
| `@babel/helper-optimise-call-expression` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/helper-optimise-call-expression) · [home](https://babel.dev/docs/en/next/babel-helper-optimise-call-expression) |
| `@babel/helper-plugin-utils` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/helper-plugin-utils) · [home](https://babel.dev/docs/en/next/babel-helper-plugin-utils) |
| `@babel/helper-replace-supers` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/helper-replace-supers) · [home](https://babel.dev/docs/en/next/babel-helper-replace-supers) |
| `@babel/helper-skip-transparent-expression-wrappers` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/helper-skip-transparent-expression-wrappers) · [home](https://github.com/babel/babel) |
| `@babel/helper-string-parser` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/helper-string-parser) · [home](https://babel.dev/docs/en/next/babel-helper-string-parser) |
| `@babel/helper-validator-identifier` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/helper-validator-identifier) · [home](https://github.com/babel/babel) |
| `@babel/helper-validator-option` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/helper-validator-option) · [home](https://github.com/babel/babel) |
| `@babel/helpers` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/helpers) · [home](https://babel.dev/docs/en/next/babel-helpers) |
| `@babel/parser` | 7.29.8 | MIT | Copyright (C) 2012-2014 by various contributors (see AUTHORS) | [npm](https://www.npmjs.com/package/@babel/parser) · [home](https://babel.dev/docs/en/next/babel-parser) |
| `@babel/plugin-syntax-jsx` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/plugin-syntax-jsx) · [home](https://babel.dev/docs/en/next/babel-plugin-syntax-jsx) |
| `@babel/plugin-syntax-typescript` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/plugin-syntax-typescript) · [home](https://babel.dev/docs/en/next/babel-plugin-syntax-typescript) |
| `@babel/plugin-transform-modules-commonjs` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/plugin-transform-modules-commonjs) · [home](https://babel.dev/docs/en/next/babel-plugin-transform-modules-commonjs) |
| `@babel/plugin-transform-react-jsx-self` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/plugin-transform-react-jsx-self) · [home](https://babel.dev/docs/en/next/babel-plugin-transform-react-jsx-self) |
| `@babel/plugin-transform-react-jsx-source` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/plugin-transform-react-jsx-source) · [home](https://babel.dev/docs/en/next/babel-plugin-transform-react-jsx-source) |
| `@babel/plugin-transform-typescript` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/plugin-transform-typescript) · [home](https://babel.dev/docs/en/next/babel-plugin-transform-typescript) |
| `@babel/preset-typescript` | 7.27.1 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/preset-typescript) · [home](https://babel.dev/docs/en/next/babel-preset-typescript) |
| `@babel/runtime` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/runtime) · [home](https://babel.dev/docs/en/next/babel-runtime) |
| `@babel/template` | 7.29.7 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/template) · [home](https://babel.dev/docs/en/next/babel-template) |
| `@babel/traverse` | 7.29.8 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/traverse) · [home](https://babel.dev/docs/en/next/babel-traverse) |
| `@babel/types` | 7.29.8 | MIT | Copyright (c) 2014-present Sebastian McKenzie and other contributors | [npm](https://www.npmjs.com/package/@babel/types) · [home](https://babel.dev/docs/en/next/babel-types) |
| `@capsizecss/unpack` | 2.4.0 | MIT | Copyright (c) 2021 SEEK | [npm](https://www.npmjs.com/package/@capsizecss/unpack) · [home](https://github.com/seek-oss/capsize) |
| `@clack/core` | 1.0.0-alpha.1 | MIT | Copyright (c) Nate Moore | [npm](https://www.npmjs.com/package/@clack/core) · [home](https://github.com/bombshell-dev/clack/tree/main/packages/core#readme) |
| `@clack/prompts` | 1.0.0-alpha.1 | MIT | Copyright (c) Nate Moore | [npm](https://www.npmjs.com/package/@clack/prompts) · [home](https://github.com/bombshell-dev/clack/tree/main/packages/prompts#readme) |
| `@cloudflare/kv-asset-handler` | 0.4.0 | MIT OR Apache-2.0 | Copyright (c) the MIT OR Apache-2.0 authors | [npm](https://www.npmjs.com/package/@cloudflare/kv-asset-handler) · [home](https://github.com/cloudflare/workers-sdk#readme) |
| `@cloudflare/unenv-preset` | 2.7.11 | MIT OR Apache-2.0 | Copyright (c) the MIT OR Apache-2.0 authors | [npm](https://www.npmjs.com/package/@cloudflare/unenv-preset) · [home](https://github.com/cloudflare/workers-sdk#readme) |
| `@cloudflare/vite-plugin` | 1.15.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@cloudflare/vite-plugin) · [home](https://github.com/cloudflare/workers-sdk/tree/main/packages/vite-plugin-cloudflare#readme) |
| `@cloudflare/workers-types` | 4.20251008.0 | MIT OR Apache-2.0 | Copyright (c) the MIT OR Apache-2.0 authors | [npm](https://www.npmjs.com/package/@cloudflare/workers-types) · [home](https://github.com/cloudflare/workerd) |
| `@corvu/dialog` | 0.2.4 | MIT | Copyright (c) 2023-2025 Jasmin Noetzli | [npm](https://www.npmjs.com/package/@corvu/dialog) · [home](https://corvu.dev) |
| `@corvu/drawer` | 0.2.4 | MIT | Copyright (c) 2023-2025 Jasmin Noetzli | [npm](https://www.npmjs.com/package/@corvu/drawer) · [home](https://corvu.dev) |
| `@corvu/utils` | 0.4.2 | MIT | Copyright (c) 2023-2024 Jasmin Noetzli | [npm](https://www.npmjs.com/package/@corvu/utils) · [home](https://corvu.dev) |
| `@cspotcode/source-map-support` | 0.8.1 | MIT | Copyright (c) 2014 Evan Wallace | [npm](https://www.npmjs.com/package/@cspotcode/source-map-support) · [home](https://github.com/cspotcode/node-source-map-support) |
| `@ctrl/tinycolor` | 4.2.0 | MIT | Copyright (c) Scott Cooper <scttcper@gmail.com> | [npm](https://www.npmjs.com/package/@ctrl/tinycolor) · [home](https://tinycolor.vercel.app) |
| `@dnd-kit/abstract` | 0.5.0 | MIT | Copyright (c) 2021, Claudéric Demers | [npm](https://www.npmjs.com/package/@dnd-kit/abstract) · [home](https://github.com/clauderic/dnd-kit) |
| `@dnd-kit/collision` | 0.5.0 | MIT | Copyright (c) 2021, Claudéric Demers | [npm](https://www.npmjs.com/package/@dnd-kit/collision) · [home](https://github.com/clauderic/dnd-kit) |
| `@dnd-kit/dom` | 0.5.0 | MIT | Copyright (c) 2021, Claudéric Demers | [npm](https://www.npmjs.com/package/@dnd-kit/dom) · [home](https://github.com/clauderic/dnd-kit) |
| `@dnd-kit/geometry` | 0.5.0 | MIT | Copyright (c) 2021, Claudéric Demers | [npm](https://www.npmjs.com/package/@dnd-kit/geometry) · [home](https://github.com/clauderic/dnd-kit) |
| `@dnd-kit/helpers` | 0.5.0 | MIT | Copyright (c) 2021, Claudéric Demers | [npm](https://www.npmjs.com/package/@dnd-kit/helpers) · [home](https://github.com/clauderic/dnd-kit) |
| `@dnd-kit/solid` | 0.5.0 | MIT | Copyright (c) 2021, Claudéric Demers | [npm](https://www.npmjs.com/package/@dnd-kit/solid) · [home](https://github.com/clauderic/dnd-kit) |
| `@dnd-kit/state` | 0.5.0 | MIT | Copyright (c) 2021, Claudéric Demers | [npm](https://www.npmjs.com/package/@dnd-kit/state) · [home](https://github.com/clauderic/dnd-kit) |
| `@dot/log` | 0.1.5 | MPL-2.0 | Copyright (c) the MPL-2.0 authors | [npm](https://www.npmjs.com/package/@dot/log) · [home](https://github.com/shellscape/dot) |
| `@effect/opentelemetry` | 4.0.0-beta.83 | MIT | Copyright (c) 2023 Effectful Technologies Inc | [npm](https://www.npmjs.com/package/@effect/opentelemetry) · [home](https://effect.website) |
| `@effect/platform-node` | 4.0.0-beta.83 | MIT | Copyright (c) 2023 Effectful Technologies Inc | [npm](https://www.npmjs.com/package/@effect/platform-node) · [home](https://effect.website) |
| `@effect/platform-node-shared` | 4.0.0-beta.83 | MIT | Copyright (c) 2023 Effectful Technologies Inc | [npm](https://www.npmjs.com/package/@effect/platform-node-shared) · [home](https://effect.website) |
| `@effect/sql-sqlite-bun` | 4.0.0-beta.83 | MIT | Copyright (c) 2023-present The Contributors | [npm](https://www.npmjs.com/package/@effect/sql-sqlite-bun) · [home](https://effect.website) |
| `@expressive-code/core` | 0.41.7 | MIT | Copyright (c) 2023 Tibor Schiemann | [npm](https://www.npmjs.com/package/@expressive-code/core) · [home](https://github.com/expressive-code/expressive-code) |
| `@expressive-code/plugin-frames` | 0.41.7 | MIT | Copyright (c) 2023 Tibor Schiemann | [npm](https://www.npmjs.com/package/@expressive-code/plugin-frames) · [home](https://github.com/expressive-code/expressive-code) |
| `@expressive-code/plugin-shiki` | 0.41.7 | MIT | Copyright (c) 2023 Tibor Schiemann | [npm](https://www.npmjs.com/package/@expressive-code/plugin-shiki) · [home](https://github.com/expressive-code/expressive-code) |
| `@expressive-code/plugin-text-markers` | 0.41.7 | MIT | Copyright (c) 2023 Tibor Schiemann | [npm](https://www.npmjs.com/package/@expressive-code/plugin-text-markers) · [home](https://github.com/expressive-code/expressive-code) |
| `@ff-labs/fff-bun` | 0.9.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@ff-labs/fff-bun) · [home](https://github.com/dmtrKovalenko/fff#readme) |
| `@floating-ui/core` | 1.8.0 | MIT | Copyright (c) 2021-present Floating UI contributors | [npm](https://www.npmjs.com/package/@floating-ui/core) · [home](https://floating-ui.com) |
| `@floating-ui/dom` | 1.8.0 | MIT | Copyright (c) 2021-present Floating UI contributors | [npm](https://www.npmjs.com/package/@floating-ui/dom) · [home](https://floating-ui.com) |
| `@floating-ui/react-dom` | 2.1.9 | MIT | Copyright (c) 2021-present Floating UI contributors | [npm](https://www.npmjs.com/package/@floating-ui/react-dom) · [home](https://floating-ui.com/docs/react-dom) |
| `@floating-ui/utils` | 0.2.12 | MIT | Copyright (c) 2021-present Floating UI contributors | [npm](https://www.npmjs.com/package/@floating-ui/utils) · [home](https://floating-ui.com) |
| `@fontsource/ibm-plex-mono` | 5.2.5 | OFL-1.1 | copyright statement(s). | [npm](https://www.npmjs.com/package/@fontsource/ibm-plex-mono) · [home](https://fontsource.org/fonts/ibm-plex-mono) |
| `@fontsource/inter` | 5.3.0 | OFL-1.1 | Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter) Inter-Italic[opsz,wght].ttf: Copyright 2016 The | [npm](https://www.npmjs.com/package/@fontsource/inter) · [home](https://fontsource.org/fonts/inter) |
| `@gar/promise-retry` | 1.0.3 | MIT | Copyright (c) 2011 Tim Koschützki (tim@debuggable.com), Felix Geisendörfer (felix@debuggable.com) | [npm](https://www.npmjs.com/package/@gar/promise-retry) · [home](git://github.com/wraithgar/node-promise-retry) |
| `@graphql-typed-document-node/core` | 3.2.0 | MIT | Copyright (c) 2020-2023 Dotan Simha | [npm](https://www.npmjs.com/package/@graphql-typed-document-node/core) · [home](git@github.com:dotansimha/graphql-typed-document-node) |
| `@hono/node-server` | 1.19.17 | MIT | Copyright (c) 2022 - present, Yusuke Wada and Hono contributors | [npm](https://www.npmjs.com/package/@hono/node-server) · [home](https://github.com/honojs/node-server) |
| `@hono/standard-validator` | 0.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@hono/standard-validator) · [home](https://github.com/honojs/middleware) |
| `@huggingface/jinja` | 0.2.2 | MIT | Copyright (c) 2023 Hugging Face | [npm](https://www.npmjs.com/package/@huggingface/jinja) · [home](https://github.com/huggingface/huggingface.js) |
| `@ibm/plex` | 6.4.1 | OFL-1.1 | Copyright (c) the OFL-1.1 authors | [npm](https://www.npmjs.com/package/@ibm/plex) · [home](https://github.com/ibm/plex) |
| `@ibm/telemetry-js` | 1.11.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@ibm/telemetry-js) · [home](https://github.com/ibm-telemetry/telemetry-js#readme) |
| `@internationalized/date` | 3.12.3 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@internationalized/date) · [home](https://github.com/adobe/react-spectrum/tree/main/packages/@internationalized/date) |
| `@internationalized/number` | 3.6.7 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@internationalized/number) · [home](https://github.com/adobe/react-spectrum) |
| `@isaacs/fs-minipass` | 4.0.1 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/@isaacs/fs-minipass) · [home](https://github.com/npm/fs-minipass) |
| `@isaacs/string-locale-compare` | 1.1.0 | ISC | Copyright (c) Isaac Z. Schlueter | [npm](https://www.npmjs.com/package/@isaacs/string-locale-compare) · [home](https://github.com/isaacs/string-locale-compare) |
| `@jridgewell/gen-mapping` | 0.3.13 | MIT | Copyright 2024 Justin Ridgewell <justin@ridgewell.name> | [npm](https://www.npmjs.com/package/@jridgewell/gen-mapping) · [home](https://github.com/jridgewell/sourcemaps/tree/main/packages/gen-mapping) |
| `@jridgewell/remapping` | 2.3.5 | MIT | Copyright 2024 Justin Ridgewell <justin@ridgewell.name> | [npm](https://www.npmjs.com/package/@jridgewell/remapping) · [home](https://github.com/jridgewell/sourcemaps/tree/main/packages/remapping) |
| `@jridgewell/resolve-uri` | 3.1.2 | MIT | Copyright 2019 Justin Ridgewell <jridgewell@google.com> | [npm](https://www.npmjs.com/package/@jridgewell/resolve-uri) · [home](https://github.com/jridgewell/resolve-uri) |
| `@jridgewell/source-map` | 0.3.11 | MIT | Copyright 2024 Justin Ridgewell <justin@ridgewell.name> | [npm](https://www.npmjs.com/package/@jridgewell/source-map) · [home](https://github.com/jridgewell/sourcemaps/tree/main/packages/source-map) |
| `@jridgewell/sourcemap-codec` | 1.5.5 | MIT | Copyright 2024 Justin Ridgewell <justin@ridgewell.name> | [npm](https://www.npmjs.com/package/@jridgewell/sourcemap-codec) · [home](https://github.com/jridgewell/sourcemaps/tree/main/packages/sourcemap-codec) |
| `@jridgewell/trace-mapping` | 0.3.31 | MIT | Copyright 2024 Justin Ridgewell <justin@ridgewell.name> | [npm](https://www.npmjs.com/package/@jridgewell/trace-mapping) · [home](https://github.com/jridgewell/sourcemaps/tree/main/packages/trace-mapping) |
| `@jsx-email/all` | 2.2.3 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/all) · [home](https://jsx.email/docs/components/all) |
| `@jsx-email/body` | 1.0.2 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/body) · [home](https://jsx.email/docs/components/body) |
| `@jsx-email/button` | 1.0.4 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/button) · [home](https://jsx.email/docs/components/button) |
| `@jsx-email/cli` | 1.4.3 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/cli) · [home](https://jsx.email/docs/core/cli) |
| `@jsx-email/column` | 1.0.3 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/column) · [home](https://jsx.email/docs/components/column) |
| `@jsx-email/container` | 1.0.2 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/container) · [home](https://jsx.email/docs/components/container) |
| `@jsx-email/doiuse-email` | 1.0.4 | MIT | Copyright (c) Leon Si <leon@leondreamed.com> (https://leondreamed.com) | [npm](https://www.npmjs.com/package/@jsx-email/doiuse-email) · [home](https://github.com/shellscape/doiuse-email#readme) |
| `@jsx-email/font` | 1.0.3 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/font) · [home](https://jsx.email/docs/components/font) |
| `@jsx-email/head` | 1.0.2 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/head) · [home](https://jsx.email/docs/components/head) |
| `@jsx-email/heading` | 1.0.2 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/heading) · [home](https://jsx.email/docs/components/heading) |
| `@jsx-email/hr` | 1.0.2 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/hr) · [home](https://jsx.email/docs/components/hr) |
| `@jsx-email/html` | 1.0.2 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/html) · [home](https://jsx.email/docs/components/html) |
| `@jsx-email/img` | 1.0.2 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/img) · [home](https://jsx.email/docs/components/img) |
| `@jsx-email/link` | 1.0.2 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/link) · [home](https://jsx.email/docs/components/link) |
| `@jsx-email/markdown` | 2.0.4 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/markdown) · [home](https://jsx.email/docs/components/markdown) |
| `@jsx-email/preview` | 1.0.2 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/preview) · [home](https://jsx.email/docs/components/preview) |
| `@jsx-email/render` | 1.1.1 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/render) · [home](https://jsx.email/docs/core/render) |
| `@jsx-email/row` | 1.0.2 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/row) · [home](https://jsx.email/docs/components/row) |
| `@jsx-email/section` | 1.0.2 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/section) · [home](https://jsx.email/docs/components/section) |
| `@jsx-email/tailwind` | 2.4.4 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/tailwind) · [home](https://jsx.email/docs/components/tailwind) |
| `@jsx-email/text` | 1.0.2 | MIT | Copyright 2022 Bu Kinoshita and Zeno Rocha | [npm](https://www.npmjs.com/package/@jsx-email/text) · [home](https://jsx.email/docs/components/text) |
| `@kobalte/core` | 0.13.11 | MIT | Copyright (c) 2024 jer3m01 <jer3m01@jer3m01.com> | [npm](https://www.npmjs.com/package/@kobalte/core) · [home](https://github.com/kobaltedev/kobalte/tree/main/packages/core#readme) |
| `@kobalte/utils` | 0.9.2 | MIT | Copyright (c) 2022 Fabien Marie-Louise | [npm](https://www.npmjs.com/package/@kobalte/utils) · [home](https://github.com/kobaltedev/kobalte/tree/main/packages/utils#readme) |
| `@kurkle/color` | 0.3.4 | MIT | Copyright (c) 2018-2024 Jukka Kurkela | [npm](https://www.npmjs.com/package/@kurkle/color) · [home](https://github.com/kurkle/color#readme) |
| `@leichtgewicht/ip-codec` | 2.0.5 | MIT | Copyright (c) 2021 Martin Heidegger | [npm](https://www.npmjs.com/package/@leichtgewicht/ip-codec) · [home](https://github.com/martinheidegger/ip-codec#readme) |
| `@lydell/node-pty` | 1.2.0-beta.12 | MIT | Copyright (c) 2026 Simon Lydell | [npm](https://www.npmjs.com/package/@lydell/node-pty) · [home](git://github.com/lydell/node-pty) |
| `@mdx-js/mdx` | 3.1.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@mdx-js/mdx) · [home](https://mdxjs.com) |
| `@mixmark-io/domino` | 2.2.0 | BSD-2-Clause | Copyright (c) 2011 The Mozilla Foundation. | [npm](https://www.npmjs.com/package/@mixmark-io/domino) · [home](https://github.com/mixmark-io/domino) |
| `@modelcontextprotocol/sdk` | 1.29.0 | MIT | Copyright (c) 2024 Anthropic, PBC | [npm](https://www.npmjs.com/package/@modelcontextprotocol/sdk) · [home](https://modelcontextprotocol.io) |
| `@motionone/animation` | 10.18.0 | MIT | Copyright (c) 2021 Matt Perry | [npm](https://www.npmjs.com/package/@motionone/animation) |
| `@motionone/dom` | 10.18.0 | MIT | Copyright (c) 2021 Matt Perry | [npm](https://www.npmjs.com/package/@motionone/dom) |
| `@motionone/easing` | 10.18.0 | MIT | Copyright (c) 2021 Matt Perry | [npm](https://www.npmjs.com/package/@motionone/easing) |
| `@motionone/generators` | 10.18.0 | MIT | Copyright (c) 2021 Matt Perry | [npm](https://www.npmjs.com/package/@motionone/generators) |
| `@motionone/types` | 10.17.1 | MIT | Copyright (c) 2021 Matt Perry | [npm](https://www.npmjs.com/package/@motionone/types) |
| `@motionone/utils` | 10.18.0 | MIT | Copyright (c) 2021 Matt Perry | [npm](https://www.npmjs.com/package/@motionone/utils) |
| `@msgpack/msgpack` | 2.8.0 | ISC | Copyright 2019 The MessagePack Community. | [npm](https://www.npmjs.com/package/@msgpack/msgpack) · [home](https://msgpack.org/) |
| `@nodelib/fs.scandir` | 2.1.5 | MIT | Copyright (c) Denis Malinochkin | [npm](https://www.npmjs.com/package/@nodelib/fs.scandir) · [home](https://github.com/nodelib/nodelib/tree/master/packages/fs/fs.scandir) |
| `@nodelib/fs.stat` | 2.0.5 | MIT | Copyright (c) Denis Malinochkin | [npm](https://www.npmjs.com/package/@nodelib/fs.stat) · [home](https://github.com/nodelib/nodelib/tree/master/packages/fs/fs.stat) |
| `@nodelib/fs.walk` | 1.2.8 | MIT | Copyright (c) Denis Malinochkin | [npm](https://www.npmjs.com/package/@nodelib/fs.walk) · [home](https://github.com/nodelib/nodelib/tree/master/packages/fs/fs.walk) |
| `@npmcli/agent` | 4.0.2 | ISC | Copyright (c) the ISC authors | [npm](https://www.npmjs.com/package/@npmcli/agent) · [home](https://github.com/npm/agent#readme) |
| `@npmcli/arborist` | 9.4.0 | ISC | Copyright npm, Inc. | [npm](https://www.npmjs.com/package/@npmcli/arborist) · [home](https://github.com/npm/cli) |
| `@npmcli/config` | 10.8.1 | ISC | Copyright (c) npm, Inc. | [npm](https://www.npmjs.com/package/@npmcli/config) · [home](https://github.com/npm/cli) |
| `@npmcli/fs` | 5.0.0 | ISC | Copyright npm, Inc. | [npm](https://www.npmjs.com/package/@npmcli/fs) · [home](https://github.com/npm/fs) |
| `@npmcli/git` | 7.0.2 | ISC | Copyright (c) npm, Inc. | [npm](https://www.npmjs.com/package/@npmcli/git) · [home](https://github.com/npm/git) |
| `@npmcli/installed-package-contents` | 4.0.0 | ISC | Copyright (c) npm, Inc. | [npm](https://www.npmjs.com/package/@npmcli/installed-package-contents) · [home](https://github.com/npm/installed-package-contents) |
| `@npmcli/map-workspaces` | 5.0.3 | ISC | Copyright npm, Inc. | [npm](https://www.npmjs.com/package/@npmcli/map-workspaces) · [home](https://github.com/npm/map-workspaces) |
| `@npmcli/metavuln-calculator` | 9.0.3 | ISC | Copyright (c) npm, Inc. | [npm](https://www.npmjs.com/package/@npmcli/metavuln-calculator) · [home](https://github.com/npm/metavuln-calculator) |
| `@npmcli/name-from-folder` | 4.0.0 | ISC | Copyright npm, Inc. | [npm](https://www.npmjs.com/package/@npmcli/name-from-folder) · [home](https://github.com/npm/name-from-folder) |
| `@npmcli/node-gyp` | 5.0.0 | ISC | Copyright (c) 2023 by GitHub Inc. | [npm](https://www.npmjs.com/package/@npmcli/node-gyp) · [home](https://github.com/npm/node-gyp) |
| `@npmcli/package-json` | 7.0.5 | ISC | Copyright GitHub Inc. | [npm](https://www.npmjs.com/package/@npmcli/package-json) · [home](https://github.com/npm/package-json) |
| `@npmcli/promise-spawn` | 9.0.1 | ISC | Copyright (c) npm, Inc. | [npm](https://www.npmjs.com/package/@npmcli/promise-spawn) · [home](https://github.com/npm/promise-spawn) |
| `@npmcli/query` | 5.0.0 | ISC | Copyright npm, Inc. | [npm](https://www.npmjs.com/package/@npmcli/query) · [home](https://github.com/npm/query) |
| `@npmcli/redact` | 4.0.0 | ISC | Copyright (c) 2024 npm | [npm](https://www.npmjs.com/package/@npmcli/redact) · [home](https://github.com/npm/redact) |
| `@npmcli/run-script` | 10.0.4 | ISC | Copyright (c) npm, Inc. | [npm](https://www.npmjs.com/package/@npmcli/run-script) · [home](https://github.com/npm/run-script) |
| `@octokit/auth-app` | 8.0.1 | MIT | Copyright (c) 2019 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/auth-app) · [home](github:octokit/auth-app.js) |
| `@octokit/auth-oauth-app` | 9.0.4 | MIT | Copyright (c) 2019 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/auth-oauth-app) · [home](github:octokit/auth-oauth-app.js) |
| `@octokit/auth-oauth-device` | 8.0.3 | MIT | Copyright (c) 2021 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/auth-oauth-device) · [home](github:octokit/auth-oauth-device.js) |
| `@octokit/auth-oauth-user` | 6.0.3 | MIT | Copyright (c) 2021 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/auth-oauth-user) · [home](https://github.com/octokit/auth-oauth-user.js) |
| `@octokit/auth-token` | 6.0.0 | MIT | Copyright (c) 2019 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/auth-token) · [home](github:octokit/auth-token.js) |
| `@octokit/core` | 7.0.7 | MIT | Copyright (c) 2019 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/core) · [home](github:octokit/core.js) |
| `@octokit/endpoint` | 11.0.4 | MIT | Copyright (c) 2018 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/endpoint) · [home](github:octokit/endpoint.js) |
| `@octokit/graphql` | 9.0.2 | MIT | Copyright (c) 2018 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/graphql) · [home](github:octokit/graphql.js) |
| `@octokit/oauth-authorization-url` | 8.0.0 | MIT | Copyright (c) 2019 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/oauth-authorization-url) · [home](github:octokit/oauth-authorization-url.js) |
| `@octokit/oauth-methods` | 6.0.4 | MIT | Copyright (c) 2021 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/oauth-methods) · [home](https://github.com/octokit/oauth-methods.js) |
| `@octokit/openapi-types` | 25.1.0 | MIT | Copyright (c) GitHub 2025 - Licensed as MIT. | [npm](https://www.npmjs.com/package/@octokit/openapi-types) · [home](https://github.com/octokit/openapi-types.ts) |
| `@octokit/plugin-paginate-rest` | 13.2.1 | MIT | MIT License Copyright (c) 2019 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/plugin-paginate-rest) · [home](github:octokit/plugin-paginate-rest.js) |
| `@octokit/plugin-request-log` | 6.0.0 | MIT | MIT License Copyright (c) 2020 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/plugin-request-log) · [home](github:octokit/plugin-request-log.js) |
| `@octokit/plugin-rest-endpoint-methods` | 16.1.1 | MIT | MIT License Copyright (c) 2019 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/plugin-rest-endpoint-methods) · [home](github:octokit/plugin-rest-endpoint-methods.js) |
| `@octokit/request` | 10.0.13 | MIT | Copyright (c) 2018 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/request) · [home](github:octokit/request.js) |
| `@octokit/request-error` | 7.1.1 | MIT | Copyright (c) 2019 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/request-error) · [home](github:octokit/request-error.js) |
| `@octokit/rest` | 22.0.0 | MIT | Copyright (c) 2012 Cloud9 IDE, Inc. (Mike de Boer) | [npm](https://www.npmjs.com/package/@octokit/rest) · [home](github:octokit/rest.js) |
| `@octokit/types` | 14.1.0 | MIT | MIT License Copyright (c) 2019 Octokit contributors | [npm](https://www.npmjs.com/package/@octokit/types) · [home](github:octokit/types.ts) |
| `@one-ini/wasm` | 0.1.1 | MIT | Copyright (c) 2019 Jed Mao | [npm](https://www.npmjs.com/package/@one-ini/wasm) · [home](https://github.com/one-ini/core) |
| `@openauthjs/openauth` | 0.0.0-20250322224806 | unknown | Copyright (c) the unknown authors | [npm](https://www.npmjs.com/package/@openauthjs/openauth) |
| `@openrouter/ai-sdk-provider` | 2.9.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@openrouter/ai-sdk-provider) · [home](https://github.com/OpenRouterTeam/ai-sdk-provider) |
| `@opentelemetry/api` | 1.9.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/api) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/api) |
| `@opentelemetry/api-logs` | 0.214.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/api-logs) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/experimental/packages/api-logs) |
| `@opentelemetry/context-async-hooks` | 2.6.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/context-async-hooks) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/packages/opentelemetry-context-async-hooks) |
| `@opentelemetry/core` | 2.6.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/core) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/packages/opentelemetry-core) |
| `@opentelemetry/exporter-trace-otlp-http` | 0.214.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/exporter-trace-otlp-http) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/experimental/packages/exporter-trace-otlp-http) |
| `@opentelemetry/otlp-exporter-base` | 0.214.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/otlp-exporter-base) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/experimental/packages/otlp-exporter-base) |
| `@opentelemetry/otlp-transformer` | 0.214.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/otlp-transformer) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/experimental/packages/otlp-transformer) |
| `@opentelemetry/resources` | 2.6.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/resources) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/packages/opentelemetry-resources) |
| `@opentelemetry/sdk-logs` | 0.214.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/sdk-logs) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/experimental/packages/sdk-logs) |
| `@opentelemetry/sdk-metrics` | 2.6.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/sdk-metrics) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/packages/sdk-metrics) |
| `@opentelemetry/sdk-trace-base` | 2.6.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/sdk-trace-base) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/packages/opentelemetry-sdk-trace-base) |
| `@opentelemetry/sdk-trace-node` | 2.6.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/sdk-trace-node) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/packages/opentelemetry-sdk-trace-node) |
| `@opentelemetry/semantic-conventions` | 1.43.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@opentelemetry/semantic-conventions) · [home](https://github.com/open-telemetry/opentelemetry-js/tree/main/semantic-conventions) |
| `@opentui/core` | 0.4.5 | MIT | Copyright (c) 2025 opentui | [npm](https://www.npmjs.com/package/@opentui/core) · [home](https://github.com/anomalyco/opentui) |
| `@opentui/keymap` | 0.4.5 | MIT | Copyright (c) 2025 opentui | [npm](https://www.npmjs.com/package/@opentui/keymap) · [home](https://github.com/anomalyco/opentui) |
| `@opentui/solid` | 0.4.5 | MIT | Copyright (c) 2025 opentui | [npm](https://www.npmjs.com/package/@opentui/solid) · [home](https://github.com/anomalyco/opentui) |
| `@oslojs/encoding` | 1.1.0 | MIT | Copyright (c) 2024 pilcrowOnPaper | [npm](https://www.npmjs.com/package/@oslojs/encoding) · [home](https://github.com/oslo-project/encoding) |
| `@pagefind/default-ui` | 1.5.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@pagefind/default-ui) · [home](https://github.com/Pagefind/pagefind) |
| `@parcel/watcher` | 2.5.1 | MIT | Copyright (c) 2017-present Devon Govett | [npm](https://www.npmjs.com/package/@parcel/watcher) · [home](https://github.com/parcel-bundler/watcher) |
| `@pierre/diffs` | 1.2.10 | apache-2.0 | copyright owner that is granting the License. | [npm](https://www.npmjs.com/package/@pierre/diffs) |
| `@pierre/theme` | 1.0.3 | MIT | Copyright (c) 2026 The Pierre Computer Company | [npm](https://www.npmjs.com/package/@pierre/theme) · [home](https://github.com/pierrecomputer/theme) |
| `@pierre/theming` | 0.0.1 | apache-2.0 | Copyright (c) the apache-2.0 authors | [npm](https://www.npmjs.com/package/@pierre/theming) |
| `@pierre/trees` | 1.0.0-beta.4 | apache-2.0 | copyright owner that is granting the License. | [npm](https://www.npmjs.com/package/@pierre/trees) |
| `@planetscale/database` | 1.19.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@planetscale/database) · [home](https://github.com/planetscale/database-js#readme) |
| `@playwright/mcp` | 0.0.83 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@playwright/mcp) · [home](https://playwright.dev) |
| `@poppinss/colors` | 4.1.6 | MIT | Copyright 2021 Harminder Virk, contributors | [npm](https://www.npmjs.com/package/@poppinss/colors) · [home](https://github.com/poppinss/colors#readme) |
| `@poppinss/dumper` | 0.6.5 | MIT | Copyright (c) 2023 | [npm](https://www.npmjs.com/package/@poppinss/dumper) · [home](https://github.com/poppinss/dumper#readme) |
| `@poppinss/exception` | 1.2.3 | MIT | Copyright (c) 2023 | [npm](https://www.npmjs.com/package/@poppinss/exception) · [home](https://github.com/poppinss/exception#readme) |
| `@preact/signals-core` | 1.14.4 | MIT | Copyright (c) 2022-present Preact Team | [npm](https://www.npmjs.com/package/@preact/signals-core) · [home](https://preactjs.com) |
| `@protobufjs/aspromise` | 1.1.2 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved. | [npm](https://www.npmjs.com/package/@protobufjs/aspromise) · [home](https://github.com/dcodeIO/protobuf.js) |
| `@protobufjs/base64` | 1.1.2 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved. | [npm](https://www.npmjs.com/package/@protobufjs/base64) · [home](https://github.com/dcodeIO/protobuf.js) |
| `@protobufjs/codegen` | 2.0.5 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved. | [npm](https://www.npmjs.com/package/@protobufjs/codegen) · [home](https://github.com/dcodeIO/protobuf.js) |
| `@protobufjs/eventemitter` | 1.1.1 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved. | [npm](https://www.npmjs.com/package/@protobufjs/eventemitter) · [home](https://github.com/dcodeIO/protobuf.js) |
| `@protobufjs/fetch` | 1.1.1 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved. | [npm](https://www.npmjs.com/package/@protobufjs/fetch) · [home](https://github.com/dcodeIO/protobuf.js) |
| `@protobufjs/float` | 1.0.2 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved. | [npm](https://www.npmjs.com/package/@protobufjs/float) · [home](https://github.com/dcodeIO/protobuf.js) |
| `@protobufjs/path` | 1.1.2 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved. | [npm](https://www.npmjs.com/package/@protobufjs/path) · [home](https://github.com/dcodeIO/protobuf.js) |
| `@protobufjs/pool` | 1.1.0 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved. | [npm](https://www.npmjs.com/package/@protobufjs/pool) · [home](https://github.com/dcodeIO/protobuf.js) |
| `@protobufjs/utf8` | 1.1.2 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved. | [npm](https://www.npmjs.com/package/@protobufjs/utf8) · [home](https://github.com/protobufjs/protobuf.js) |
| `@radix-ui/colors` | 1.0.1 | MIT | Copyright (c) 2021 Radix | [npm](https://www.npmjs.com/package/@radix-ui/colors) |
| `@radix-ui/primitive` | 1.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/primitive) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-arrow` | 1.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-arrow) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-collapsible` | 1.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-collapsible) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-collection` | 1.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-collection) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-compose-refs` | 1.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-compose-refs) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-context` | 1.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-context) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-direction` | 1.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-direction) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-dismissable-layer` | 1.0.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-dismissable-layer) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-focus-guards` | 1.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-focus-guards) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-focus-scope` | 1.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-focus-scope) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-id` | 1.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-id) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-popover` | 1.0.6 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-popover) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-popper` | 1.1.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-popper) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-portal` | 1.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-portal) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-presence` | 1.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-presence) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-primitive` | 1.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-primitive) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-roving-focus` | 1.0.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-roving-focus) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-slot` | 1.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-slot) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-toggle` | 1.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-toggle) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-toggle-group` | 1.0.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-toggle-group) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-tooltip` | 1.0.6 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-tooltip) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-use-callback-ref` | 1.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-use-callback-ref) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-use-controllable-state` | 1.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-use-controllable-state) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-use-escape-keydown` | 1.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-use-escape-keydown) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-use-layout-effect` | 1.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-use-layout-effect) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-use-rect` | 1.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-use-rect) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-use-size` | 1.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-use-size) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/react-visually-hidden` | 1.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/react-visually-hidden) · [home](https://radix-ui.com/primitives) |
| `@radix-ui/rect` | 1.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@radix-ui/rect) · [home](https://radix-ui.com/primitives) |
| `@remix-run/node-fetch-server` | 0.8.1 | MIT | Copyright (c) 2024 Michael Jackson | [npm](https://www.npmjs.com/package/@remix-run/node-fetch-server) · [home](https://github.com/remix-run/remix/tree/main/packages/node-fetch-server#readme) |
| `@remix-run/router` | 1.9.0 | MIT | Copyright (c) React Training LLC 2015-2019 | [npm](https://www.npmjs.com/package/@remix-run/router) · [home](https://github.com/remix-run/react-router) |
| `@rolldown/pluginutils` | 1.0.0-beta.27 | MIT | Copyright (c) 2024-present VoidZero Inc. & Contributors | [npm](https://www.npmjs.com/package/@rolldown/pluginutils) · [home](https://github.com/rolldown/rolldown) |
| `@rollup/pluginutils` | 5.4.0 | MIT | Copyright (c) 2019 RollupJS Plugin Contributors (https://github.com/rollup/plugins/graphs/contributors) | [npm](https://www.npmjs.com/package/@rollup/pluginutils) · [home](https://github.com/rollup/plugins/tree/master/packages/pluginutils#readme) |
| `@selderee/plugin-htmlparser2` | 0.11.0 | MIT | Copyright (c) 2021-2022 KillyMXI <killy@mxii.eu.org> | [npm](https://www.npmjs.com/package/@selderee/plugin-htmlparser2) · [home](https://github.com/mxxii/selderee) |
| `@sentry-internal/browser-utils` | 10.36.0 | MIT | Copyright (c) 2020 Functional Software, Inc. dba Sentry | [npm](https://www.npmjs.com/package/@sentry-internal/browser-utils) · [home](https://github.com/getsentry/sentry-javascript/tree/master/packages/browser-utils) |
| `@sentry-internal/feedback` | 10.36.0 | MIT | Copyright (c) 2023 Functional Software, Inc. dba Sentry | [npm](https://www.npmjs.com/package/@sentry-internal/feedback) · [home](https://github.com/getsentry/sentry-javascript/tree/master/packages/feedback) |
| `@sentry-internal/replay` | 10.36.0 | MIT | Copyright (c) 2022 Functional Software, Inc. dba Sentry | [npm](https://www.npmjs.com/package/@sentry-internal/replay) · [home](https://docs.sentry.io/platforms/javascript/session-replay/) |
| `@sentry-internal/replay-canvas` | 10.36.0 | MIT | Copyright (c) 2024 Functional Software, Inc. dba Sentry | [npm](https://www.npmjs.com/package/@sentry-internal/replay-canvas) · [home](https://docs.sentry.io/platforms/javascript/session-replay/) |
| `@sentry/browser` | 10.36.0 | MIT | Copyright (c) 2019 Functional Software, Inc. dba Sentry | [npm](https://www.npmjs.com/package/@sentry/browser) · [home](https://github.com/getsentry/sentry-javascript/tree/master/packages/browser) |
| `@sentry/core` | 10.36.0 | MIT | Copyright (c) 2019 Functional Software, Inc. dba Sentry | [npm](https://www.npmjs.com/package/@sentry/core) · [home](https://github.com/getsentry/sentry-javascript/tree/master/packages/core) |
| `@sentry/solid` | 10.36.0 | MIT | Copyright (c) 2024 Functional Software, Inc. dba Sentry | [npm](https://www.npmjs.com/package/@sentry/solid) · [home](https://github.com/getsentry/sentry-javascript/tree/master/packages/solid) |
| `@shikijs/core` | 3.9.2 | MIT | Copyright (c) 2021 Pine Wu | [npm](https://www.npmjs.com/package/@shikijs/core) · [home](https://github.com/shikijs/shiki#readme) |
| `@shikijs/engine-javascript` | 4.2.0 | MIT | Copyright (c) 2021 Pine Wu | [npm](https://www.npmjs.com/package/@shikijs/engine-javascript) · [home](https://github.com/shikijs/shiki#readme) |
| `@shikijs/engine-oniguruma` | 4.2.0 | MIT | Copyright (c) 2021 Pine Wu | [npm](https://www.npmjs.com/package/@shikijs/engine-oniguruma) · [home](https://github.com/shikijs/shiki#readme) |
| `@shikijs/langs` | 4.2.0 | MIT | Copyright (c) 2021 Pine Wu | [npm](https://www.npmjs.com/package/@shikijs/langs) · [home](https://github.com/shikijs/shiki#readme) |
| `@shikijs/stream` | 4.2.0 | MIT | Copyright (c) 2021 Pine Wu | [npm](https://www.npmjs.com/package/@shikijs/stream) · [home](https://github.com/shikijs/shiki#readme) |
| `@shikijs/themes` | 4.2.0 | MIT | Copyright (c) 2021 Pine Wu | [npm](https://www.npmjs.com/package/@shikijs/themes) · [home](https://github.com/shikijs/shiki#readme) |
| `@shikijs/transformers` | 3.9.2 | MIT | Copyright (c) 2021 Pine Wu | [npm](https://www.npmjs.com/package/@shikijs/transformers) · [home](https://github.com/shikijs/shiki#readme) |
| `@shikijs/types` | 3.9.2 | MIT | Copyright (c) 2021 Pine Wu | [npm](https://www.npmjs.com/package/@shikijs/types) · [home](https://github.com/shikijs/shiki#readme) |
| `@shikijs/vscode-textmate` | 10.0.2 | MIT | Copyright (c) Microsoft Corporation | [npm](https://www.npmjs.com/package/@shikijs/vscode-textmate) · [home](https://github.com/shikijs/vscode-textmate) |
| `@sigstore/bundle` | 4.0.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@sigstore/bundle) · [home](https://github.com/sigstore/sigstore-js/tree/main/packages/bundle#readme) |
| `@sigstore/core` | 3.2.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@sigstore/core) · [home](https://github.com/sigstore/sigstore-js/tree/main/packages/core#readme) |
| `@sigstore/protobuf-specs` | 0.5.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@sigstore/protobuf-specs) · [home](https://github.com/sigstore/protobuf-specs#readme) |
| `@sigstore/sign` | 4.1.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@sigstore/sign) · [home](https://github.com/sigstore/sigstore-js/tree/main/packages/sign#readme) |
| `@sigstore/tuf` | 4.0.2 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@sigstore/tuf) · [home](https://github.com/sigstore/sigstore-js/tree/main/packages/tuf#readme) |
| `@sigstore/verify` | 3.1.1 | Apache-2.0 | Copyright (c) the Apache-2.0 authors | [npm](https://www.npmjs.com/package/@sigstore/verify) · [home](https://github.com/sigstore/sigstore-js/tree/main/packages/verify#readme) |
| `@silvia-odwyer/photon-node` | 0.3.4 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@silvia-odwyer/photon-node) · [home](https://silvia-odwyer.github.io/photon/) |
| `@sindresorhus/is` | 7.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@sindresorhus/is) · [home](sindresorhus/is) |
| `@slack/bolt` | 3.22.0 | MIT | Copyright (c) 2016-2018 Robots & Pencils | [npm](https://www.npmjs.com/package/@slack/bolt) · [home](https://slack.dev/bolt-js) |
| `@slack/logger` | 4.0.1 | MIT | Copyright (c) 2014- Slack Technologies, LLC | [npm](https://www.npmjs.com/package/@slack/logger) · [home](https://docs.slack.dev/tools/node-slack-sdk/) |
| `@slack/oauth` | 2.6.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@slack/oauth) · [home](https://slack.dev/node-slack-sdk/oauth) |
| `@slack/socket-mode` | 1.3.6 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@slack/socket-mode) · [home](https://slack.dev/node-slack-sdk/socket-mode) |
| `@slack/types` | 2.22.0 | MIT | Copyright (c) 2014- Slack Technologies, LLC | [npm](https://www.npmjs.com/package/@slack/types) · [home](https://docs.slack.dev/tools/node-slack-sdk/reference/types/) |
| `@slack/web-api` | 6.13.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@slack/web-api) · [home](https://slack.dev/node-slack-sdk/web-api) |
| `@smithy/config-resolver` | 4.7.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/config-resolver) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/config-resolver) |
| `@smithy/core` | 3.37.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/core) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/core) |
| `@smithy/credential-provider-imds` | 4.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/credential-provider-imds) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/credential-provider-imds) |
| `@smithy/eventstream-codec` | 4.2.7 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/eventstream-codec) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/eventstream-codec) |
| `@smithy/fetch-http-handler` | 5.8.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/fetch-http-handler) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/fetch-http-handler) |
| `@smithy/hash-node` | 4.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/hash-node) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/hash-node) |
| `@smithy/invalid-dependency` | 4.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/invalid-dependency) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/invalid-dependency) |
| `@smithy/middleware-content-length` | 4.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/middleware-content-length) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/middleware-content-length) |
| `@smithy/middleware-endpoint` | 4.7.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/middleware-endpoint) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/middleware-endpoint) |
| `@smithy/middleware-retry` | 4.8.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/middleware-retry) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/middleware-retry) |
| `@smithy/middleware-serde` | 4.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/middleware-serde) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/middleware-serde) |
| `@smithy/middleware-stack` | 4.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/middleware-stack) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/middleware-stack) |
| `@smithy/node-config-provider` | 4.6.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/node-config-provider) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/node-config-provider) |
| `@smithy/node-http-handler` | 4.13.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/node-http-handler) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/node-http-handler) |
| `@smithy/protocol-http` | 5.6.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/protocol-http) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/protocol-http) |
| `@smithy/signature-v4` | 5.7.4 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/signature-v4) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/signature-v4) |
| `@smithy/smithy-client` | 4.15.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/smithy-client) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/smithy-client) |
| `@smithy/types` | 4.19.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/types) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/types) |
| `@smithy/url-parser` | 4.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/url-parser) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/url-parser) |
| `@smithy/util-base64` | 4.6.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/util-base64) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/util-base64) |
| `@smithy/util-body-length-browser` | 4.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/util-body-length-browser) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/util-body-length-browser) |
| `@smithy/util-body-length-node` | 4.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/util-body-length-node) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/util-body-length-node) |
| `@smithy/util-buffer-from` | 4.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/util-buffer-from) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/util-buffer-from) |
| `@smithy/util-config-provider` | 4.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/util-config-provider) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/util-config-provider) |
| `@smithy/util-defaults-mode-browser` | 4.6.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/util-defaults-mode-browser) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/util-defaults-mode-node) |
| `@smithy/util-defaults-mode-node` | 4.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/util-defaults-mode-node) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/util-defaults-mode-node) |
| `@smithy/util-endpoints` | 3.7.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/util-endpoints) · [home](https://github.com/smithy-lang/smithy-typescript/tree/master/packages/util-endpoints) |
| `@smithy/util-hex-encoding` | 4.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/util-hex-encoding) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/util-hex-encoding) |
| `@smithy/util-middleware` | 4.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/util-middleware) · [home](https://github.com/smithy-lang/smithy-typescript/tree/master/packages/util-middleware) |
| `@smithy/util-retry` | 4.6.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/util-retry) · [home](https://github.com/smithy-lang/smithy-typescript/tree/master/packages/util-retry) |
| `@smithy/util-utf8` | 4.2.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@smithy/util-utf8) · [home](https://github.com/smithy-lang/smithy-typescript/tree/main/packages/util-utf8) |
| `@socket.io/component-emitter` | 3.1.2 | MIT | Copyright (c) 2014 Component contributors <dev@component.io> | [npm](https://www.npmjs.com/package/@socket.io/component-emitter) · [home](https://github.com/socketio/emitter) |
| `@solid-primitives/active-element` | 2.1.3 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/active-element) · [home](https://primitives.solidjs.community/package/active-element) |
| `@solid-primitives/audio` | 1.4.2 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/audio) · [home](https://primitives.solidjs.community/package/audio) |
| `@solid-primitives/bounds` | 0.1.3 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/bounds) · [home](https://primitives.solidjs.community/package/bounds) |
| `@solid-primitives/event-bus` | 1.1.2 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/event-bus) · [home](https://primitives.solidjs.community/package/event-bus) |
| `@solid-primitives/event-listener` | 2.4.5 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/event-listener) · [home](https://primitives.solidjs.community/package/event-listener) |
| `@solid-primitives/i18n` | 2.2.1 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/i18n) · [home](https://primitives.solidjs.community/package/i18n) |
| `@solid-primitives/keyed` | 1.5.3 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/keyed) · [home](https://primitives.solidjs.community/package/keyed) |
| `@solid-primitives/map` | 0.4.13 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/map) · [home](https://primitives.solidjs.community/package/map) |
| `@solid-primitives/media` | 2.3.3 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/media) · [home](https://primitives.solidjs.community/package/media) |
| `@solid-primitives/memo` | 1.5.1 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/memo) · [home](https://primitives.solidjs.community/package/memo) |
| `@solid-primitives/props` | 3.2.4 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/props) · [home](https://primitives.solidjs.community/package/props) |
| `@solid-primitives/refs` | 1.1.4 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/refs) · [home](https://primitives.solidjs.community/package/refs) |
| `@solid-primitives/resize-observer` | 2.1.5 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/resize-observer) · [home](https://primitives.solidjs.community/package/resize-observer) |
| `@solid-primitives/rootless` | 1.5.4 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/rootless) · [home](https://primitives.solidjs.community/package/rootless) |
| `@solid-primitives/scheduled` | 1.5.3 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/scheduled) · [home](https://primitives.solidjs.community/package/scheduled) |
| `@solid-primitives/scroll` | 2.1.3 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/scroll) · [home](https://primitives.solidjs.community/package/scroll) |
| `@solid-primitives/static-store` | 0.1.4 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/static-store) · [home](https://primitives.solidjs.community/package/static-store) |
| `@solid-primitives/storage` | 4.3.3 | MIT | Copyright (c) 2021 Solid Core Team | [npm](https://www.npmjs.com/package/@solid-primitives/storage) · [home](https://primitives.solidjs.community/package/storage) |
| `@solid-primitives/timer` | 1.4.4 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/timer) · [home](https://primitives.solidjs.community/package/timer) |
| `@solid-primitives/trigger` | 1.2.4 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/trigger) · [home](https://primitives.solidjs.community/package/trigger) |
| `@solid-primitives/utils` | 6.4.1 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/utils) · [home](https://github.com/solidjs-community/solid-primitives/tree/main/packages/utils#readme) |
| `@solid-primitives/websocket` | 1.3.1 | MIT | Copyright (c) 2021 Solid Primitives Working Group | [npm](https://www.npmjs.com/package/@solid-primitives/websocket) · [home](https://primitives.solidjs.community/package/websocket) |
| `@solidjs/meta` | 0.29.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/@solidjs/meta) · [home](https://github.com/solidjs/solid-meta) |
| `@solidjs/router` | 0.15.4 | MIT | Copyright (c) 2020-2022 Ryan Carniato | [npm](https://www.npmjs.com/package/@solidjs/router) · [home](https://github.com/solidjs/solid-router#readme) |
| `@solidjs/start` | 1.3.2 | MIT | Copyright (c) 2021 Ryan Carniato | [npm](https://www.npmjs.com/package/@solidjs/start) · [home](https://start.solidjs.com/) |
| `@speed-highlight/core` | 1.2.24 | CC0-1.0 | Copyright (c) the CC0-1.0 authors | [npm](https://www.npmjs.com/package/@speed-highlight/core) · [home](https://github.com/speed-highlight/core#readme) |
| `@standard-schema/spec` | 1.0.0 | MIT | Copyright (c) 2024 Colin McDonnell | [npm](https://www.npmjs.com/package/@standard-schema/spec) · [home](https://standardschema.dev) |
| `@stripe/stripe-js` | 8.6.1 | MIT | Copyright (c) 2017 Stripe | [npm](https://www.npmjs.com/package/@stripe/stripe-js) · [home](https://stripe.com/docs/js) |
| `@swc/helpers` | 0.5.23 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@swc/helpers) · [home](https://swc.rs) |
| `@tanstack/directive-functions-plugin` | 1.121.21 | MIT | Copyright (c) 2021-present Tanner Linsley | [npm](https://www.npmjs.com/package/@tanstack/directive-functions-plugin) · [home](https://tanstack.com/start) |
| `@tanstack/query-core` | 5.91.2 | MIT | Copyright (c) 2021-present Tanner Linsley | [npm](https://www.npmjs.com/package/@tanstack/query-core) · [home](https://tanstack.com/query) |
| `@tanstack/router-utils` | 1.162.2 | MIT | Copyright (c) 2021-present Tanner Linsley | [npm](https://www.npmjs.com/package/@tanstack/router-utils) · [home](https://tanstack.com/router) |
| `@tanstack/server-functions-plugin` | 1.121.21 | MIT | Copyright (c) 2021-present Tanner Linsley | [npm](https://www.npmjs.com/package/@tanstack/server-functions-plugin) · [home](https://tanstack.com/start) |
| `@tanstack/solid-query` | 5.91.4 | MIT | Copyright (c) 2021-present Tanner Linsley | [npm](https://www.npmjs.com/package/@tanstack/solid-query) · [home](https://tanstack.com/query) |
| `@tanstack/solid-virtual` | 3.13.32 | MIT | Copyright (c) 2021-present Tanner Linsley | [npm](https://www.npmjs.com/package/@tanstack/solid-virtual) · [home](https://tanstack.com/virtual) |
| `@tanstack/virtual-core` | 3.17.3 | MIT | Copyright (c) 2021-present Tanner Linsley | [npm](https://www.npmjs.com/package/@tanstack/virtual-core) · [home](https://tanstack.com/virtual) |
| `@thisbeyond/solid-dnd` | 0.7.5 | MIT | Copyright (c) 2021 Martin Pengelly-Phillips | [npm](https://www.npmjs.com/package/@thisbeyond/solid-dnd) · [home](https://github.com/thisbeyond/solid-dnd#readme) |
| `@tsconfig/bun` | 1.0.11 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@tsconfig/bun) · [home](https://github.com/tsconfig/bases) |
| `@tufjs/canonical-json` | 2.0.0 | MIT | Copyright (c) 2022 GitHub and the TUF Contributors | [npm](https://www.npmjs.com/package/@tufjs/canonical-json) · [home](https://github.com/theupdateframework/tuf-js/tree/main/packages/canonical-json#readme) |
| `@tufjs/models` | 4.1.0 | MIT | Copyright (c) 2022 GitHub and the TUF Contributors | [npm](https://www.npmjs.com/package/@tufjs/models) · [home](https://github.com/theupdateframework/tuf-js/tree/main/packages/models#readme) |
| `@types/babel__core` | 7.20.5 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/babel__core) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/babel__core) |
| `@types/babel__generator` | 7.27.0 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/babel__generator) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/babel__generator) |
| `@types/babel__template` | 7.4.4 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/babel__template) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/babel__template) |
| `@types/babel__traverse` | 7.28.0 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/babel__traverse) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/babel__traverse) |
| `@types/body-parser` | 1.19.6 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/body-parser) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/body-parser) |
| `@types/connect` | 3.4.38 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/connect) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/connect) |
| `@types/debug` | 4.1.13 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/debug) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/debug) |
| `@types/estree` | 1.0.9 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/estree) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/estree) |
| `@types/estree-jsx` | 1.0.5 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/estree-jsx) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/estree-jsx) |
| `@types/express` | 4.17.25 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/express) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/express) |
| `@types/express-serve-static-core` | 4.19.9 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/express-serve-static-core) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/express-serve-static-core) |
| `@types/fontkit` | 2.0.9 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/fontkit) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/fontkit) |
| `@types/hast` | 3.0.5 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/hast) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/hast) |
| `@types/http-errors` | 2.0.5 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/http-errors) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/http-errors) |
| `@types/is-stream` | 1.1.0 | MIT | Copyright (c) Microsoft Corporation. All rights reserved. | [npm](https://www.npmjs.com/package/@types/is-stream) · [home](https://www.github.com/DefinitelyTyped/DefinitelyTyped) |
| `@types/js-yaml` | 4.0.9 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/js-yaml) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/js-yaml) |
| `@types/jsonwebtoken` | 8.5.9 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/jsonwebtoken) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/jsonwebtoken) |
| `@types/luxon` | 3.7.1 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/luxon) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/luxon) |
| `@types/mdast` | 4.0.4 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/mdast) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/mdast) |
| `@types/mdx` | 2.0.14 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/mdx) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/mdx) |
| `@types/mime` | 1.3.5 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/mime) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/mime) |
| `@types/ms` | 2.1.0 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/ms) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/ms) |
| `@types/nlcst` | 2.0.3 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/nlcst) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/nlcst) |
| `@types/node` | 24.12.2 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/node) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/node) |
| `@types/promise.allsettled` | 1.0.6 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/promise.allsettled) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/promise.allsettled) |
| `@types/prop-types` | 15.7.15 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/prop-types) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/prop-types) |
| `@types/qs` | 6.15.1 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/qs) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/qs) |
| `@types/range-parser` | 1.2.7 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/range-parser) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/range-parser) |
| `@types/react` | 18.0.25 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/react) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/react) |
| `@types/retry` | 0.12.0 | MIT | Copyright (c) Microsoft Corporation. All rights reserved. | [npm](https://www.npmjs.com/package/@types/retry) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped) |
| `@types/sax` | 1.2.7 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/sax) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/sax) |
| `@types/scheduler` | 0.26.0 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/scheduler) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/scheduler) |
| `@types/send` | 0.17.6 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/send) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/send) |
| `@types/serve-static` | 1.15.10 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/serve-static) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/serve-static) |
| `@types/tsscmp` | 1.0.2 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/tsscmp) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/tsscmp) |
| `@types/unist` | 3.0.3 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/unist) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/unist) |
| `@types/ws` | 8.18.1 | MIT | Copyright (c) Microsoft Corporation. | [npm](https://www.npmjs.com/package/@types/ws) · [home](https://github.com/DefinitelyTyped/DefinitelyTyped/tree/master/types/ws) |
| `@ungap/structured-clone` | 1.3.3 | ISC | Copyright (c) 2021, Andrea Giammarchi, @WebReflection | [npm](https://www.npmjs.com/package/@ungap/structured-clone) · [home](https://github.com/ungap/structured-clone#readme) |
| `@upstash/redis` | 1.38.0 | MIT | Copyright (c) 2021 Upstash, Inc. | [npm](https://www.npmjs.com/package/@upstash/redis) · [home](https://github.com/upstash/upstash-redis#readme) |
| `@vercel/oidc` | 3.2.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@vercel/oidc) · [home](https://vercel.com) |
| `@vinxi/plugin-directives` | 0.5.1 | MIT | Copyright (c) 2024 Nikhil Saraf | [npm](https://www.npmjs.com/package/@vinxi/plugin-directives) · [home](https://github.com/nksaraf/vinxi) |
| `@vinxi/server-components` | 0.5.1 | MIT | Copyright (c) 2024 Nikhil Saraf | [npm](https://www.npmjs.com/package/@vinxi/server-components) · [home](https://github.com/nksaraf/vinxi) |
| `@vitejs/plugin-react` | 4.7.0 | MIT | Copyright (c) 2019-present, Yuxi (Evan) You and Vite contributors | [npm](https://www.npmjs.com/package/@vitejs/plugin-react) · [home](https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-react#readme) |
| `@wonderwhy-er/desktop-commander` | unresolved | unknown | Copyright (c) the package authors | [npm](https://www.npmjs.com/package/@wonderwhy-er/desktop-commander) |
| `@xenova/transformers` | 2.17.2 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/@xenova/transformers) · [home](https://github.com/xenova/transformers.js#readme) |
| `@zip.js/zip.js` | 2.7.62 | BSD-3-Clause | Copyright (c) 2023, Gildas Lormeau | [npm](https://www.npmjs.com/package/@zip.js/zip.js) · [home](https://gildas-lormeau.github.io/zip.js) |
| `@zyraxon/ecosystem` | 20.10.0 | unknown | Copyright (c) the unknown authors | [npm](https://www.npmjs.com/package/@zyraxon/ecosystem) |
| `abbrev` | 4.0.0 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/abbrev) · [home](https://github.com/npm/abbrev-js) |
| `abort-controller` | 3.0.0 | MIT | Copyright (c) 2017 Toru Nagashima | [npm](https://www.npmjs.com/package/abort-controller) · [home](https://github.com/mysticatea/abort-controller#readme) |
| `accepts` | 1.3.8 | MIT | Copyright (c) 2014 Jonathan Ong <me@jongleberry.com> | [npm](https://www.npmjs.com/package/accepts) · [home](jshttp/accepts) |
| `acorn` | 8.15.0 | MIT | Copyright (C) 2012-2022 by various contributors (see AUTHORS) | [npm](https://www.npmjs.com/package/acorn) · [home](https://github.com/acornjs/acorn) |
| `acorn-jsx` | 5.3.2 | MIT | Copyright (C) 2012-2017 by Ingvar Stepanyan | [npm](https://www.npmjs.com/package/acorn-jsx) · [home](https://github.com/acornjs/acorn-jsx) |
| `acorn-loose` | 8.5.2 | MIT | Copyright (C) 2012-2020 by various contributors (see AUTHORS) | [npm](https://www.npmjs.com/package/acorn-loose) · [home](https://github.com/acornjs/acorn) |
| `acorn-typescript` | 1.4.13 | MIT | Copyright (c) 2022 Tyreal Hu | [npm](https://www.npmjs.com/package/acorn-typescript) · [home](https://github.com/TyrealHu/acorn-typescript#readme) |
| `acorn-walk` | 8.3.2 | MIT | Copyright (C) 2012-2020 by various contributors (see AUTHORS) | [npm](https://www.npmjs.com/package/acorn-walk) · [home](https://github.com/acornjs/acorn) |
| `agent-base` | 7.1.4 | MIT | Copyright (c) 2013 Nathan Rajlich <nathan@tootallnate.net> | [npm](https://www.npmjs.com/package/agent-base) · [home](https://github.com/TooTallNate/proxy-agents) |
| `ai` | 6.0.168 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/ai) · [home](https://ai-sdk.dev/docs) |
| `ai-gateway-provider` | 3.1.2 | MIT | Copyright (c) 2025 Cloudflare, Inc. | [npm](https://www.npmjs.com/package/ai-gateway-provider) · [home](https://developers.cloudflare.com/ai-gateway/integrations/vercel-ai-sdk/) |
| `ajv` | 8.20.0 | MIT | Copyright (c) 2015-2021 Evgeny Poberezkin | [npm](https://www.npmjs.com/package/ajv) · [home](https://ajv.js.org) |
| `ajv-formats` | 3.0.1 | MIT | Copyright (c) 2020 Evgeny Poberezkin | [npm](https://www.npmjs.com/package/ajv-formats) · [home](https://github.com/ajv-validator/ajv-formats#readme) |
| `ansi-align` | 3.0.1 | ISC | Copyright (c) 2016, Contributors | [npm](https://www.npmjs.com/package/ansi-align) · [home](https://github.com/nexdrew/ansi-align#readme) |
| `ansi-regex` | 6.3.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/ansi-regex) · [home](chalk/ansi-regex) |
| `ansi-styles` | 4.3.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/ansi-styles) · [home](chalk/ansi-styles) |
| `ansis` | 4.3.1 | ISC | Copyright (c) 2026, webdiscus | [npm](https://www.npmjs.com/package/ansis) · [home](webdiscus/ansis) |
| `arg` | 5.0.2 | MIT | Copyright (c) 2021 Vercel, Inc. | [npm](https://www.npmjs.com/package/arg) · [home](vercel/arg) |
| `argparse` | 1.0.10 | MIT | Copyright (C) 2012 by Vitaly Puzrin | [npm](https://www.npmjs.com/package/argparse) · [home](nodeca/argparse) |
| `aria-hidden` | 1.2.6 | MIT | Copyright (c) 2017 Anton Korzunov | [npm](https://www.npmjs.com/package/aria-hidden) · [home](https://github.com/theKashey/aria-hidden#readme) |
| `aria-query` | 5.3.2 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/aria-query) · [home](https://github.com/A11yance/aria-query#readme) |
| `array-buffer-byte-length` | 1.0.2 | MIT | Copyright (c) 2023 Inspect JS | [npm](https://www.npmjs.com/package/array-buffer-byte-length) · [home](https://github.com/inspect-js/array-buffer-byte-length#readme) |
| `array-flatten` | 1.1.1 | MIT | Copyright (c) 2014 Blake Embrey (hello@blakeembrey.com) | [npm](https://www.npmjs.com/package/array-flatten) · [home](https://github.com/blakeembrey/array-flatten) |
| `array-iterate` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/array-iterate) · [home](wooorm/array-iterate) |
| `array-union` | 2.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/array-union) · [home](sindresorhus/array-union) |
| `array.prototype.map` | 1.0.8 | MIT | Copyright (c) 2019 Jordan Harband | [npm](https://www.npmjs.com/package/array.prototype.map) · [home](https://github.com/es-shims/Array.prototype.map#readme) |
| `arraybuffer.prototype.slice` | 1.0.4 | MIT | Copyright (c) 2023 ECMAScript Shims | [npm](https://www.npmjs.com/package/arraybuffer.prototype.slice) · [home](https://github.com/es-shims/ArrayBuffer.prototype.slice#readme) |
| `ast-types` | 0.16.1 | MIT | Copyright (c) 2013 Ben Newman <bn@cs.stanford.edu> | [npm](https://www.npmjs.com/package/ast-types) · [home](http://github.com/benjamn/ast-types) |
| `astring` | 1.9.0 | MIT | Copyright (c) 2015, David Bonnet <david@bonnet.cc> | [npm](https://www.npmjs.com/package/astring) · [home](https://github.com/davidbonnet/astring) |
| `astro` | 5.7.13 | MIT | Copyright (c) 2021 Fred K. Schott | [npm](https://www.npmjs.com/package/astro) · [home](https://astro.build) |
| `astro-expressive-code` | 0.41.7 | MIT | Copyright (c) 2023 Tibor Schiemann | [npm](https://www.npmjs.com/package/astro-expressive-code) · [home](https://github.com/expressive-code/expressive-code) |
| `async-function` | 1.0.0 | MIT | Copyright (c) 2016 EduardoRFS | [npm](https://www.npmjs.com/package/async-function) · [home](https://github.com/ljharb/async-function#readme) |
| `asynckit` | 0.4.0 | MIT | Copyright (c) 2016 Alex Indigo | [npm](https://www.npmjs.com/package/asynckit) · [home](https://github.com/alexindigo/asynckit#readme) |
| `atomically` | 2.1.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/atomically) · [home](github:fabiospampinato/atomically) |
| `autoprefixer` | 10.5.4 | MIT | Copyright 2013 Andrey Sitnik <andrey@sitnik.es> | [npm](https://www.npmjs.com/package/autoprefixer) · [home](postcss/autoprefixer) |
| `available-typed-arrays` | 1.0.7 | MIT | Copyright (c) 2020 Inspect JS | [npm](https://www.npmjs.com/package/available-typed-arrays) · [home](https://github.com/inspect-js/available-typed-arrays#readme) |
| `aws4fetch` | 1.0.20 | MIT | Copyright 2018 Michael Hart (michael.hart.au@gmail.com) | [npm](https://www.npmjs.com/package/aws4fetch) · [home](https://github.com/mhart/aws4fetch) |
| `axios` | 1.19.0 | MIT | # Copyright (c) 2014-present Matt Zabriskie & Collaborators | [npm](https://www.npmjs.com/package/axios) · [home](https://axios-http.com) |
| `axobject-query` | 4.1.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/axobject-query) · [home](https://github.com/A11yance/axobject-query#readme) |
| `b4a` | 1.8.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/b4a) · [home](https://github.com/holepunchto/b4a#readme) |
| `babel-dead-code-elimination` | 1.0.12 | MIT | Copyright (c) 2024 Pedro Cattori | [npm](https://www.npmjs.com/package/babel-dead-code-elimination) · [home](pcattori/babel-dead-code-elimination) |
| `babel-plugin-jsx-dom-expressions` | 0.40.7 | MIT | Copyright (c) 2018-2019 Ryan Carniato | [npm](https://www.npmjs.com/package/babel-plugin-jsx-dom-expressions) · [home](https://github.com/ryansolid/dom-expressions/blob/main/packages/babel-plugin-jsx-dom-expressions) |
| `babel-plugin-module-resolver` | 5.0.2 | MIT | Copyright (c) 2015 Tommy Leunen <tommy.leunen@gmail.com> (tommyleunen.com) | [npm](https://www.npmjs.com/package/babel-plugin-module-resolver) · [home](https://github.com/tleunen/babel-plugin-module-resolver) |
| `babel-preset-solid` | 1.9.12 | MIT | Copyright (c) 2016-2025 Ryan Carniato | [npm](https://www.npmjs.com/package/babel-preset-solid) · [home](https://github.com/solidjs/solid/blob/main/packages/babel-preset-solid#readme) |
| `bail` | 2.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/bail) · [home](wooorm/bail) |
| `balanced-match` | 4.0.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/balanced-match) · [home](git://github.com/juliangruber/balanced-match) |
| `bare-events` | 2.9.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/bare-events) · [home](https://github.com/holepunchto/bare-events#readme) |
| `bare-fs` | 4.8.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/bare-fs) · [home](https://github.com/holepunchto/bare-fs#readme) |
| `bare-path` | 3.1.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/bare-path) · [home](https://github.com/holepunchto/bare-path#readme) |
| `bare-stream` | 2.13.3 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/bare-stream) · [home](https://github.com/holepunchto/bare-stream#readme) |
| `bare-url` | 2.5.2 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/bare-url) · [home](https://github.com/holepunchto/bare-url) |
| `base-64` | 1.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/base-64) · [home](https://mths.be/base64) |
| `base64-js` | 1.5.1 | MIT | Copyright (c) 2014 Jameson Little | [npm](https://www.npmjs.com/package/base64-js) · [home](https://github.com/beatgammit/base64-js) |
| `baseline-browser-mapping` | 2.11.14 | Apache-2.0 | Copyright (c) the Apache-2.0 authors | [npm](https://www.npmjs.com/package/baseline-browser-mapping) · [home](https://github.com/web-platform-dx/baseline-browser-mapping) |
| `bcp-47` | 2.1.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/bcp-47) · [home](wooorm/bcp-47) |
| `bcp-47-match` | 2.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/bcp-47-match) · [home](wooorm/bcp-47-match) |
| `before-after-hook` | 4.0.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/before-after-hook) · [home](github:gr2m/before-after-hook) |
| `bignumber.js` | 9.3.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/bignumber.js) · [home](https://github.com/MikeMcl/bignumber.js) |
| `bin-links` | 6.0.2 | ISC | Copyright (c) npm, Inc. | [npm](https://www.npmjs.com/package/bin-links) · [home](https://github.com/npm/bin-links) |
| `blake3-wasm` | 2.1.5 | MIT | Copyright (c) 2019 Connor Peet | [npm](https://www.npmjs.com/package/blake3-wasm) · [home](https://github.com/connor4312/blake3#readme) |
| `blob-to-buffer` | 1.2.9 | MIT | Copyright (c) Feross Aboukhadijeh | [npm](https://www.npmjs.com/package/blob-to-buffer) · [home](https://github.com/feross/blob-to-buffer) |
| `body-parser` | 1.20.6 | MIT | Copyright (c) 2014 Jonathan Ong <me@jongleberry.com> | [npm](https://www.npmjs.com/package/body-parser) · [home](expressjs/body-parser) |
| `bonjour-service` | 1.3.0 | MIT | Copyright (https://github.com/onlxltd/bonjour-service) (c) 2021 ON LX Limited | [npm](https://www.npmjs.com/package/bonjour-service) · [home](https://github.com/onlxltd/bonjour-service) |
| `boolbase` | 1.0.0 | ISC | Copyright (c) the ISC authors | [npm](https://www.npmjs.com/package/boolbase) · [home](https://github.com/fb55/boolbase) |
| `bowser` | 2.14.1 | MIT | Copyright 2015, Dustin Diaz (the "Original Author") | [npm](https://www.npmjs.com/package/bowser) · [home](https://github.com/bowser-js/bowser) |
| `boxen` | 8.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/boxen) · [home](sindresorhus/boxen) |
| `brace-expansion` | 5.0.9 | MIT | Copyright Julian Gruber <julian@juliangruber.com> | [npm](https://www.npmjs.com/package/brace-expansion) · [home](https://github.com/juliangruber/brace-expansion) |
| `braces` | 3.0.3 | MIT | Copyright (c) 2014-present, Jon Schlinkert. | [npm](https://www.npmjs.com/package/braces) · [home](https://github.com/micromatch/braces) |
| `brotli` | 1.3.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/brotli) · [home](https://github.com/devongovett/brotli.js) |
| `browserslist` | 4.28.8 | MIT | Copyright 2014 Andrey Sitnik <andrey@sitnik.es> and other contributors | [npm](https://www.npmjs.com/package/browserslist) · [home](browserslist/browserslist) |
| `buffer` | 6.0.3 | MIT | Copyright (c) Feross Aboukhadijeh, and other contributors. | [npm](https://www.npmjs.com/package/buffer) · [home](https://github.com/feross/buffer) |
| `buffer-equal-constant-time` | 1.0.1 | BSD-3-Clause | Copyright (c) the BSD-3-Clause authors | [npm](https://www.npmjs.com/package/buffer-equal-constant-time) · [home](git@github.com:goinstant/buffer-equal-constant-time) |
| `buffer-from` | 1.1.2 | MIT | Copyright (c) 2016, 2018 Linus Unnebäck | [npm](https://www.npmjs.com/package/buffer-from) · [home](LinusU/buffer-from) |
| `builder-util-runtime` | 9.7.0 | MIT | Copyright (c) 2015 Loopline Systems | [npm](https://www.npmjs.com/package/builder-util-runtime) · [home](https://github.com/electron-userland/electron-builder) |
| `bun-ffi-structs` | 0.2.4 | MIT | Copyright 2025 Anomaly | [npm](https://www.npmjs.com/package/bun-ffi-structs) · [home](https://github.com/sst/bun-ffi-structs) |
| `bun-pty` | 0.4.8 | MIT | Copyright (c) 2025 Dilip Thapa | [npm](https://www.npmjs.com/package/bun-pty) · [home](https://github.com/sursaone/bun-pty#readme) |
| `bytes` | 3.1.2 | MIT | Copyright (c) 2012-2014 TJ Holowaychuk <tj@vision-media.ca> | [npm](https://www.npmjs.com/package/bytes) · [home](visionmedia/bytes.js) |
| `cacache` | 20.0.4 | ISC | Copyright (c) npm, Inc. | [npm](https://www.npmjs.com/package/cacache) · [home](https://github.com/npm/cacache) |
| `call-bind` | 1.0.9 | MIT | Copyright (c) 2020 Jordan Harband | [npm](https://www.npmjs.com/package/call-bind) · [home](https://github.com/ljharb/call-bind#readme) |
| `call-bind-apply-helpers` | 1.0.2 | MIT | Copyright (c) 2024 Jordan Harband | [npm](https://www.npmjs.com/package/call-bind-apply-helpers) · [home](https://github.com/ljharb/call-bind-apply-helpers#readme) |
| `call-bound` | 1.0.4 | MIT | Copyright (c) 2024 Jordan Harband | [npm](https://www.npmjs.com/package/call-bound) · [home](https://github.com/ljharb/call-bound#readme) |
| `camel-case` | 4.1.2 | MIT | Copyright (c) 2014 Blake Embrey (hello@blakeembrey.com) | [npm](https://www.npmjs.com/package/camel-case) · [home](https://github.com/blakeembrey/change-case/tree/master/packages/camel-case#readme) |
| `camelcase` | 8.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/camelcase) · [home](sindresorhus/camelcase) |
| `caniuse-lite` | 1.0.30001809 | CC-BY-4.0 | copyright and certain other rights. Our licenses are | [npm](https://www.npmjs.com/package/caniuse-lite) · [home](browserslist/caniuse-lite) |
| `ccount` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/ccount) · [home](wooorm/ccount) |
| `chalk` | 4.1.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/chalk) · [home](chalk/chalk) |
| `character-entities` | 2.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/character-entities) · [home](wooorm/character-entities) |
| `character-entities-html4` | 2.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/character-entities-html4) · [home](wooorm/character-entities-html4) |
| `character-entities-legacy` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/character-entities-legacy) · [home](wooorm/character-entities-legacy) |
| `character-reference-invalid` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/character-reference-invalid) · [home](wooorm/character-reference-invalid) |
| `chart.js` | 4.5.1 | MIT | Copyright (c) 2014-2024 Chart.js Contributors | [npm](https://www.npmjs.com/package/chart.js) · [home](https://www.chartjs.org) |
| `cheerio` | 1.0.0-rc.12 | MIT | Copyright (c) 2022 The Cheerio contributors | [npm](https://www.npmjs.com/package/cheerio) · [home](https://cheerio.js.org/) |
| `cheerio-select` | 2.1.0 | BSD-2-Clause | Copyright (c) Felix Böhm | [npm](https://www.npmjs.com/package/cheerio-select) · [home](git://github.com/cheeriojs/cheerio-select) |
| `chokidar` | 4.0.3 | MIT | Copyright (c) 2012 Paul Miller (https://paulmillr.com), Elan Shanker | [npm](https://www.npmjs.com/package/chokidar) · [home](https://github.com/paulmillr/chokidar) |
| `chownr` | 3.0.0 | BlueOak-1.0.0 | copyright in it. | [npm](https://www.npmjs.com/package/chownr) · [home](git://github.com/isaacs/chownr) |
| `chromium-bidi` | 159.0.8129-0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/chromium-bidi) · [home](https://github.com/GoogleChromeLabs/chromium-bidi) |
| `ci-info` | 4.4.0 | MIT | Copyright (c) 2016 Thomas Watson Steen | [npm](https://www.npmjs.com/package/ci-info) · [home](https://github.com/watson/ci-info) |
| `classnames` | 2.3.2 | MIT | Copyright (c) 2018 Jed Watson | [npm](https://www.npmjs.com/package/classnames) · [home](https://github.com/JedWatson/classnames) |
| `clean-css` | 5.3.3 | MIT | Copyright (C) 2017 JakubPawlowicz.com | [npm](https://www.npmjs.com/package/clean-css) · [home](https://github.com/clean-css/clean-css) |
| `cli-boxes` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/cli-boxes) · [home](sindresorhus/cli-boxes) |
| `cli-spinners` | 3.4.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/cli-spinners) · [home](sindresorhus/cli-spinners) |
| `cli-truncate` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/cli-truncate) · [home](sindresorhus/cli-truncate) |
| `clipboardy` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/clipboardy) · [home](sindresorhus/clipboardy) |
| `cliui` | 9.0.1 | ISC | Copyright (c) the ISC authors | [npm](https://www.npmjs.com/package/cliui) · [home](yargs/cliui) |
| `clone` | 2.1.2 | MIT | Copyright © 2011-2015 Paul Vorbach <paul@vorba.ch> | [npm](https://www.npmjs.com/package/clone) · [home](git://github.com/pvorb/node-clone) |
| `clsx` | 2.1.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/clsx) · [home](lukeed/clsx) |
| `cmd-shim` | 8.0.0 | ISC | Copyright (c) npm, Inc. and Contributors | [npm](https://www.npmjs.com/package/cmd-shim) · [home](https://github.com/npm/cmd-shim) |
| `collapse-white-space` | 2.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/collapse-white-space) · [home](wooorm/collapse-white-space) |
| `color` | 4.2.3 | MIT | Copyright (c) 2012 Heather Arthur | [npm](https://www.npmjs.com/package/color) · [home](Qix-/color) |
| `color-convert` | 2.0.1 | MIT | Copyright (c) 2011-2016 Heather Arthur <fayearthur@gmail.com> | [npm](https://www.npmjs.com/package/color-convert) · [home](Qix-/color-convert) |
| `color-name` | 1.1.4 | MIT | Copyright (c) 2015 Dmitry Ivanov | [npm](https://www.npmjs.com/package/color-name) · [home](https://github.com/colorjs/color-name) |
| `color-string` | 1.9.1 | MIT | Copyright (c) 2011 Heather Arthur <fayearthur@gmail.com> | [npm](https://www.npmjs.com/package/color-string) · [home](Qix-/color-string) |
| `combined-stream` | 1.0.8 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/combined-stream) · [home](https://github.com/felixge/node-combined-stream) |
| `comma-separated-tokens` | 2.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/comma-separated-tokens) · [home](wooorm/comma-separated-tokens) |
| `commander` | 12.1.0 | MIT | Copyright (c) 2011 TJ Holowaychuk <tj@vision-media.ca> | [npm](https://www.npmjs.com/package/commander) · [home](https://github.com/tj/commander.js) |
| `common-ancestor-path` | 2.0.0 | BlueOak-1.0.0 | copyright in it. | [npm](https://www.npmjs.com/package/common-ancestor-path) · [home](git@github.com:isaacs/common-ancestor-path) |
| `condense-newlines` | 0.2.1 | MIT | Copyright (c) 2014-2016, Jon Schlinkert. | [npm](https://www.npmjs.com/package/condense-newlines) · [home](https://github.com/jonschlinkert/condense-newlines) |
| `conf` | 15.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/conf) · [home](sindresorhus/conf) |
| `config-chain` | 1.1.13 | MIT | Copyright (c) 2011 Dominic Tarr | [npm](https://www.npmjs.com/package/config-chain) · [home](http://github.com/dominictarr/config-chain) |
| `consola` | 3.4.2 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/consola) · [home](unjs/consola) |
| `content-disposition` | 0.5.4 | MIT | Copyright (c) 2014-2017 Douglas Christopher Wilson | [npm](https://www.npmjs.com/package/content-disposition) · [home](jshttp/content-disposition) |
| `content-type` | 1.0.5 | MIT | Copyright (c) 2015 Douglas Christopher Wilson | [npm](https://www.npmjs.com/package/content-type) · [home](jshttp/content-type) |
| `convert-source-map` | 2.0.0 | MIT | Copyright 2013 Thorsten Lorenz. | [npm](https://www.npmjs.com/package/convert-source-map) · [home](https://github.com/thlorenz/convert-source-map) |
| `cookie` | 1.1.1 | MIT | Copyright (c) 2012-2014 Roman Shtylman <shtylman@gmail.com> | [npm](https://www.npmjs.com/package/cookie) · [home](jshttp/cookie) |
| `cookie-es` | 2.0.1 | MIT | Cookie-es copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/cookie-es) · [home](unjs/cookie-es) |
| `cookie-signature` | 1.0.7 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/cookie-signature) · [home](https://github.com/visionmedia/node-cookie-signature) |
| `cors` | 2.8.6 | MIT | Copyright (c) 2013 Troy Goode <troygoode@gmail.com> | [npm](https://www.npmjs.com/package/cors) · [home](expressjs/cors) |
| `cross-fetch` | 3.2.0 | MIT | Copyright (c) 2017 Leonardo Quixadá | [npm](https://www.npmjs.com/package/cross-fetch) · [home](https://github.com/lquixada/cross-fetch) |
| `cross-spawn` | 7.0.6 | MIT | Copyright (c) 2018 Made With MOXY Lda <hello@moxy.studio> | [npm](https://www.npmjs.com/package/cross-spawn) · [home](https://github.com/moxystudio/node-cross-spawn) |
| `crossws` | 0.4.10 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/crossws) · [home](https://crossws.h3.dev) |
| `css-select` | 5.2.2 | BSD-2-Clause | Copyright (c) Felix Böhm | [npm](https://www.npmjs.com/package/css-select) · [home](git://github.com/fb55/css-select) |
| `css-selector-parser` | 3.3.0 | MIT | Copyright (c) 2013 Dulin Marat | [npm](https://www.npmjs.com/package/css-selector-parser) · [home](https://github.com/mdevils/css-selector-parser) |
| `css-tree` | 3.2.1 | MIT | Copyright (C) 2016-2026 by Roman Dvornov | [npm](https://www.npmjs.com/package/css-tree) · [home](csstree/csstree) |
| `css-what` | 6.2.2 | BSD-2-Clause | Copyright (c) Felix Böhm | [npm](https://www.npmjs.com/package/css-what) · [home](https://github.com/fb55/css-what) |
| `cssesc` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/cssesc) · [home](https://mths.be/cssesc) |
| `csstype` | 3.2.3 | MIT | Copyright (c) 2017-2018 Fredrik Nicol | [npm](https://www.npmjs.com/package/csstype) · [home](https://github.com/frenic/csstype) |
| `d3-array` | 3.2.4 | ISC | Copyright 2010-2023 Mike Bostock | [npm](https://www.npmjs.com/package/d3-array) · [home](https://d3js.org/d3-array/) |
| `d3-color` | 3.1.0 | ISC | Copyright 2010-2022 Mike Bostock | [npm](https://www.npmjs.com/package/d3-color) · [home](https://d3js.org/d3-color/) |
| `d3-format` | 3.1.2 | ISC | Copyright 2010-2026 Mike Bostock | [npm](https://www.npmjs.com/package/d3-format) · [home](https://d3js.org/d3-format/) |
| `d3-geo` | 3.1.1 | ISC | Copyright 2010-2024 Mike Bostock | [npm](https://www.npmjs.com/package/d3-geo) · [home](https://d3js.org/d3-geo/) |
| `d3-interpolate` | 3.0.1 | ISC | Copyright 2010-2021 Mike Bostock | [npm](https://www.npmjs.com/package/d3-interpolate) · [home](https://d3js.org/d3-interpolate/) |
| `d3-scale` | 4.0.2 | ISC | Copyright 2010-2021 Mike Bostock | [npm](https://www.npmjs.com/package/d3-scale) · [home](https://d3js.org/d3-scale/) |
| `d3-time` | 3.1.0 | ISC | Copyright 2010-2022 Mike Bostock | [npm](https://www.npmjs.com/package/d3-time) · [home](https://d3js.org/d3-time/) |
| `d3-time-format` | 4.1.0 | ISC | Copyright 2010-2021 Mike Bostock | [npm](https://www.npmjs.com/package/d3-time-format) · [home](https://d3js.org/d3-time-format/) |
| `data-view-buffer` | 1.0.2 | MIT | Copyright (c) 2023 Jordan Harband | [npm](https://www.npmjs.com/package/data-view-buffer) · [home](https://github.com/inspect-js/data-view-buffer#readme) |
| `data-view-byte-length` | 1.0.2 | MIT | Copyright (c) 2024 Jordan Harband | [npm](https://www.npmjs.com/package/data-view-byte-length) · [home](https://github.com/inspect-js/data-view-byte-length#readme) |
| `data-view-byte-offset` | 1.0.1 | MIT | Copyright (c) 2024 Jordan Harband | [npm](https://www.npmjs.com/package/data-view-byte-offset) · [home](https://github.com/inspect-js/data-view-byte-offset#readme) |
| `db0` | 0.3.4 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/db0) · [home](unjs/db0) |
| `debounce-fn` | 6.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/debounce-fn) · [home](sindresorhus/debounce-fn) |
| `debug` | 4.4.3 | MIT | Copyright (c) 2014-2017 TJ Holowaychuk <tj@vision-media.ca> | [npm](https://www.npmjs.com/package/debug) · [home](git://github.com/debug-js/debug) |
| `decimal.js` | 10.5.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/decimal.js) · [home](https://github.com/MikeMcl/decimal.js) |
| `decode-named-character-reference` | 1.3.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/decode-named-character-reference) · [home](wooorm/decode-named-character-reference) |
| `decompress-response` | 6.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/decompress-response) · [home](sindresorhus/decompress-response) |
| `deep-extend` | 0.6.0 | MIT | Copyright (c) 2013-2018, Viacheslav Lotsmanov | [npm](https://www.npmjs.com/package/deep-extend) · [home](https://github.com/unclechu/node-deep-extend) |
| `deepmerge` | 4.3.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/deepmerge) · [home](https://github.com/TehShrike/deepmerge) |
| `define-data-property` | 1.1.4 | MIT | Copyright (c) 2023 Jordan Harband | [npm](https://www.npmjs.com/package/define-data-property) · [home](https://github.com/ljharb/define-data-property#readme) |
| `define-properties` | 1.2.1 | MIT | Copyright (C) 2015 Jordan Harband | [npm](https://www.npmjs.com/package/define-properties) · [home](git://github.com/ljharb/define-properties) |
| `defu` | 6.1.7 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/defu) · [home](unjs/defu) |
| `delayed-stream` | 1.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/delayed-stream) · [home](https://github.com/felixge/node-delayed-stream) |
| `depd` | 2.0.0 | MIT | Copyright (c) 2014-2018 Douglas Christopher Wilson | [npm](https://www.npmjs.com/package/depd) · [home](dougwilson/nodejs-depd) |
| `dequal` | 2.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/dequal) · [home](lukeed/dequal) |
| `destroy` | 1.2.0 | MIT | Copyright (c) 2014 Jonathan Ong me@jongleberry.com | [npm](https://www.npmjs.com/package/destroy) · [home](stream-utils/destroy) |
| `detect-libc` | 1.0.3 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/detect-libc) · [home](git://github.com/lovell/detect-libc) |
| `detect-node-es` | 1.1.0 | MIT | Copyright (c) 2017 Ilya Kantor | [npm](https://www.npmjs.com/package/detect-node-es) · [home](https://github.com/thekashey/detect-node) |
| `deterministic-object-hash` | 2.0.2 | MIT | Copyright (c) 2022 Zane Bauman | [npm](https://www.npmjs.com/package/deterministic-object-hash) · [home](https://github.com/zbauman3/Deterministic-Object-Hash#readme) |
| `devalue` | 5.9.0 | MIT | Copyright (c) 2018-19 [these people](https://github.com/rich-harris/devalue/graphs/contributors) | [npm](https://www.npmjs.com/package/devalue) · [home](sveltejs/devalue) |
| `devlop` | 1.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/devlop) · [home](wooorm/devlop) |
| `dfa` | 1.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/dfa) · [home](https://github.com/devongovett/dfa#readme) |
| `diacritics` | 1.3.0 | MIT | Copyright (c) 2014 Andrew Kelley | [npm](https://www.npmjs.com/package/diacritics) · [home](https://github.com/andrewrk/node-diacritics) |
| `diff` | 8.0.2 | BSD-3-Clause | Copyright (c) 2009-2015, Kevin Decker <kpdecker@gmail.com> | [npm](https://www.npmjs.com/package/diff) · [home](git://github.com/kpdecker/jsdiff) |
| `dir-glob` | 3.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/dir-glob) · [home](kevva/dir-glob) |
| `direction` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/direction) · [home](wooorm/direction) |
| `dlv` | 1.1.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/dlv) · [home](developit/dlv) |
| `dns-packet` | 5.6.1 | MIT | Copyright (c) 2016 Mathias Buus | [npm](https://www.npmjs.com/package/dns-packet) · [home](https://github.com/mafintosh/dns-packet) |
| `dom-serializer` | 2.0.0 | MIT | Copyright (c) 2014 The cheeriojs contributors | [npm](https://www.npmjs.com/package/dom-serializer) · [home](git://github.com/cheeriojs/dom-serializer) |
| `domelementtype` | 2.3.0 | BSD-2-Clause | Copyright (c) Felix Böhm | [npm](https://www.npmjs.com/package/domelementtype) · [home](git://github.com/fb55/domelementtype) |
| `domhandler` | 5.0.3 | BSD-2-Clause | Copyright (c) Felix Böhm | [npm](https://www.npmjs.com/package/domhandler) · [home](git://github.com/fb55/domhandler) |
| `dompurify` | 3.3.1 | (MPL-2.0 OR Apache-2.0) | Copyright 2025 Dr.-Ing. Mario Heiderich, Cure53 | [npm](https://www.npmjs.com/package/dompurify) · [home](https://github.com/cure53/DOMPurify) |
| `domutils` | 3.2.2 | BSD-2-Clause | Copyright (c) Felix Böhm | [npm](https://www.npmjs.com/package/domutils) · [home](git://github.com/fb55/domutils) |
| `dot-case` | 3.0.4 | MIT | Copyright (c) 2014 Blake Embrey (hello@blakeembrey.com) | [npm](https://www.npmjs.com/package/dot-case) · [home](https://github.com/blakeembrey/change-case/tree/master/packages/dot-case#readme) |
| `dot-prop` | 8.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/dot-prop) · [home](sindresorhus/dot-prop) |
| `drizzle-orm` | 1.0.0-rc.2 | Apache-2.0 | Copyright (c) the Apache-2.0 authors | [npm](https://www.npmjs.com/package/drizzle-orm) · [home](https://orm.drizzle.team) |
| `dset` | 3.1.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/dset) · [home](lukeed/dset) |
| `dunder-proto` | 1.0.1 | MIT | Copyright (c) 2024 ECMAScript Shims | [npm](https://www.npmjs.com/package/dunder-proto) · [home](https://github.com/es-shims/dunder-proto#readme) |
| `ecdsa-sig-formatter` | 1.0.11 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/ecdsa-sig-formatter) · [home](https://github.com/Brightspace/node-ecdsa-sig-formatter#readme) |
| `editorconfig` | 1.0.7 | MIT | Copyright © 2012 EditorConfig Team | [npm](https://www.npmjs.com/package/editorconfig) · [home](git://github.com/editorconfig/editorconfig-core-js) |
| `ee-first` | 1.1.1 | MIT | Copyright (c) 2014 Jonathan Ong me@jongleberry.com | [npm](https://www.npmjs.com/package/ee-first) · [home](jonathanong/ee-first) |
| `effect` | 4.0.0-beta.83 | MIT | Copyright (c) 2023 Effectful Technologies Inc | [npm](https://www.npmjs.com/package/effect) · [home](https://effect.website) |
| `electron-context-menu` | 4.1.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/electron-context-menu) · [home](sindresorhus/electron-context-menu) |
| `electron-dl` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/electron-dl) · [home](sindresorhus/electron-dl) |
| `electron-is-dev` | 3.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/electron-is-dev) · [home](sindresorhus/electron-is-dev) |
| `electron-log` | 5.4.4 | MIT | Copyright (c) 2016 Alexey Prokhorov | [npm](https://www.npmjs.com/package/electron-log) · [home](https://github.com/megahertz/electron-log#readme) |
| `electron-store` | 11.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/electron-store) · [home](sindresorhus/electron-store) |
| `electron-to-chromium` | 1.5.406 | ISC | Copyright 2018 Kilian Valkhof | [npm](https://www.npmjs.com/package/electron-to-chromium) · [home](https://github.com/Kilian/electron-to-chromium) |
| `electron-updater` | 6.8.9 | MIT | Copyright (c) 2015 Loopline Systems | [npm](https://www.npmjs.com/package/electron-updater) · [home](https://github.com/electron-userland/electron-builder) |
| `electron-window-state` | 5.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/electron-window-state) · [home](mawie81/electron-window-state) |
| `emoji-regex` | 10.6.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/emoji-regex) · [home](https://mths.be/emoji-regex) |
| `encodeurl` | 2.0.0 | MIT | Copyright (c) 2016 Douglas Christopher Wilson | [npm](https://www.npmjs.com/package/encodeurl) · [home](pillarjs/encodeurl) |
| `end-of-stream` | 1.4.5 | MIT | Copyright (c) 2014 Mathias Buus | [npm](https://www.npmjs.com/package/end-of-stream) · [home](https://github.com/mafintosh/end-of-stream) |
| `engine.io-client` | 6.6.6 | MIT | Copyright (c) 2014-present Guillermo Rauch and Socket.IO contributors | [npm](https://www.npmjs.com/package/engine.io-client) · [home](https://github.com/socketio/socket.io/tree/main/packages/engine.io-client#readme) |
| `engine.io-parser` | 5.2.3 | MIT | Copyright (c) 2014-present Guillermo Rauch and Socket.IO contributors | [npm](https://www.npmjs.com/package/engine.io-parser) · [home](https://github.com/socketio/socket.io/tree/main/packages/engine.io-parser#readme) |
| `entities` | 7.0.1 | BSD-2-Clause | Copyright (c) Felix Böhm | [npm](https://www.npmjs.com/package/entities) · [home](https://github.com/fb55/entities) |
| `env-paths` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/env-paths) · [home](sindresorhus/env-paths) |
| `error-stack-parser` | 2.1.4 | MIT | Copyright (c) 2017 Eric Wendelin and other contributors | [npm](https://www.npmjs.com/package/error-stack-parser) · [home](https://www.stacktracejs.com) |
| `error-stack-parser-es` | 1.0.5 | MIT | Copyright (c) 2023-PRESENT Anthony Fu <https://github.com/antfu> | [npm](https://www.npmjs.com/package/error-stack-parser-es) · [home](https://github.com/antfu/error-stack-parser-es#readme) |
| `es-abstract` | 1.24.2 | MIT | Copyright (C) 2015 Jordan Harband | [npm](https://www.npmjs.com/package/es-abstract) · [home](git://github.com/ljharb/es-abstract) |
| `es-abstract-get` | 1.0.0 | MIT | Copyright (c) 2026 Jordan Harband | [npm](https://www.npmjs.com/package/es-abstract-get) · [home](https://github.com/ljharb/es-abstract-get#readme) |
| `es-array-method-boxes-properly` | 1.0.0 | MIT | Copyright (c) 2019 Jordan Harband | [npm](https://www.npmjs.com/package/es-array-method-boxes-properly) · [home](https://github.com/ljharb/es-array-method-boxes-properly#readme) |
| `es-define-property` | 1.0.1 | MIT | Copyright (c) 2024 Jordan Harband | [npm](https://www.npmjs.com/package/es-define-property) · [home](https://github.com/ljharb/es-define-property#readme) |
| `es-errors` | 1.3.0 | MIT | Copyright (c) 2024 Jordan Harband | [npm](https://www.npmjs.com/package/es-errors) · [home](https://github.com/ljharb/es-errors#readme) |
| `es-get-iterator` | 1.1.3 | MIT | Copyright (c) 2019 Jordan Harband | [npm](https://www.npmjs.com/package/es-get-iterator) · [home](https://github.com/ljharb/es-get-iterator#readme) |
| `es-module-lexer` | 1.7.0 | MIT | Copyright (C) 2018-2022 Guy Bedford | [npm](https://www.npmjs.com/package/es-module-lexer) · [home](https://github.com/guybedford/es-module-lexer#readme) |
| `es-object-atoms` | 1.1.2 | MIT | Copyright (c) 2024 Jordan Harband | [npm](https://www.npmjs.com/package/es-object-atoms) · [home](https://github.com/ljharb/es-object-atoms#readme) |
| `es-set-tostringtag` | 2.1.0 | MIT | Copyright (c) 2022 ECMAScript Shims | [npm](https://www.npmjs.com/package/es-set-tostringtag) · [home](https://github.com/es-shims/es-set-tostringtag#readme) |
| `es-to-primitive` | 1.3.4 | MIT | Copyright (c) 2015 Jordan Harband | [npm](https://www.npmjs.com/package/es-to-primitive) · [home](git://github.com/ljharb/es-to-primitive) |
| `esast-util-from-estree` | 2.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/esast-util-from-estree) · [home](syntax-tree/esast-util-from-estree) |
| `esast-util-from-js` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/esast-util-from-js) · [home](syntax-tree/esast-util-from-js) |
| `esbuild` | 0.25.12 | MIT | Copyright (c) 2020 Evan Wallace | [npm](https://www.npmjs.com/package/esbuild) · [home](https://github.com/evanw/esbuild) |
| `esbuild-plugin-copy` | 2.1.1 | MIT | Copyright (c) 2022 LinbuduLab | [npm](https://www.npmjs.com/package/esbuild-plugin-copy) · [home](https://github.com/LinbuduLab/esbuild-plugins/tree/master/packages/esbuild-plugin-copy#readme) |
| `escalade` | 3.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/escalade) · [home](lukeed/escalade) |
| `escape-goat` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/escape-goat) · [home](sindresorhus/escape-goat) |
| `escape-html` | 1.0.3 | MIT | Copyright (c) 2012-2013 TJ Holowaychuk | [npm](https://www.npmjs.com/package/escape-html) · [home](component/escape-html) |
| `escape-string-regexp` | 5.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/escape-string-regexp) · [home](sindresorhus/escape-string-regexp) |
| `esprima` | 4.0.1 | BSD-2-Clause | Copyright (c) the BSD-2-Clause authors | [npm](https://www.npmjs.com/package/esprima) · [home](http://esprima.org) |
| `estree-util-attach-comments` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/estree-util-attach-comments) · [home](syntax-tree/estree-util-attach-comments) |
| `estree-util-build-jsx` | 3.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/estree-util-build-jsx) · [home](syntax-tree/estree-util-build-jsx) |
| `estree-util-is-identifier-name` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/estree-util-is-identifier-name) · [home](syntax-tree/estree-util-is-identifier-name) |
| `estree-util-scope` | 1.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/estree-util-scope) · [home](syntax-tree/estree-util-scope) |
| `estree-util-to-js` | 2.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/estree-util-to-js) · [home](syntax-tree/estree-util-to-js) |
| `estree-util-visit` | 2.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/estree-util-visit) · [home](syntax-tree/estree-util-visit) |
| `estree-walker` | 3.0.3 | MIT | Copyright (c) 2015-20 [these people](https://github.com/Rich-Harris/estree-walker/graphs/contributors) | [npm](https://www.npmjs.com/package/estree-walker) · [home](https://github.com/Rich-Harris/estree-walker) |
| `etag` | 1.8.1 | MIT | Copyright (c) 2014-2016 Douglas Christopher Wilson | [npm](https://www.npmjs.com/package/etag) · [home](jshttp/etag) |
| `event-target-shim` | 5.0.1 | MIT | Copyright (c) 2015 Toru Nagashima | [npm](https://www.npmjs.com/package/event-target-shim) · [home](https://github.com/mysticatea/event-target-shim) |
| `eventemitter3` | 4.0.7 | MIT | Copyright (c) 2014 Arnout Kazemier | [npm](https://www.npmjs.com/package/eventemitter3) · [home](git://github.com/primus/eventemitter3) |
| `events` | 3.3.0 | MIT | Copyright Joyent, Inc. and other Node contributors. | [npm](https://www.npmjs.com/package/events) · [home](git://github.com/Gozala/events) |
| `events-universal` | 1.0.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/events-universal) · [home](https://github.com/holepunchto/events-universal#readme) |
| `eventsource` | 3.0.7 | MIT | Copyright (c) EventSource GitHub organisation | [npm](https://www.npmjs.com/package/eventsource) · [home](https://github.com/EventSource/eventsource#readme) |
| `eventsource-parser` | 3.1.1 | MIT | Copyright (c) 2026 Espen Hovlandsdal <espen@hovlandsdal.com> | [npm](https://www.npmjs.com/package/eventsource-parser) · [home](https://github.com/rexxars/eventsource-parser#readme) |
| `execa` | 8.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/execa) · [home](sindresorhus/execa) |
| `exit-hook` | 2.2.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/exit-hook) · [home](sindresorhus/exit-hook) |
| `expand-template` | 2.0.3 | (MIT OR WTFPL) | Copyright (c) 2018 Lars-Magnus Skog | [npm](https://www.npmjs.com/package/expand-template) · [home](https://github.com/ralphtheninja/expand-template) |
| `exponential-backoff` | 3.1.3 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/exponential-backoff) · [home](https://github.com/coveooss/exponential-backoff#readme) |
| `express` | 4.22.2 | MIT | Copyright (c) 2009-2014 TJ Holowaychuk <tj@vision-media.ca> | [npm](https://www.npmjs.com/package/express) · [home](http://expressjs.com/) |
| `express-rate-limit` | 8.6.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/express-rate-limit) · [home](https://github.com/express-rate-limit/express-rate-limit) |
| `expressive-code` | 0.41.7 | MIT | Copyright (c) 2023 Tibor Schiemann | [npm](https://www.npmjs.com/package/expressive-code) · [home](https://github.com/expressive-code/expressive-code) |
| `ext-list` | 2.2.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/ext-list) · [home](kevva/ext-list) |
| `ext-name` | 5.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/ext-name) · [home](kevva/ext-name) |
| `extend` | 3.0.2 | MIT | Copyright (c) 2014 Stefan Thomas | [npm](https://www.npmjs.com/package/extend) · [home](https://github.com/justmoon/node-extend) |
| `extend-shallow` | 2.0.1 | MIT | Copyright (c) 2014-2015, Jon Schlinkert. | [npm](https://www.npmjs.com/package/extend-shallow) · [home](https://github.com/jonschlinkert/extend-shallow) |
| `fast-check` | 4.9.0 | MIT | Copyright (c) 2017 Nicolas DUBIEN | [npm](https://www.npmjs.com/package/fast-check) · [home](https://fast-check.dev/) |
| `fast-deep-equal` | 3.1.3 | MIT | Copyright (c) 2017 Evgeny Poberezkin | [npm](https://www.npmjs.com/package/fast-deep-equal) · [home](https://github.com/epoberezkin/fast-deep-equal#readme) |
| `fast-fifo` | 1.3.2 | MIT | Copyright (c) 2019 Mathias Buus | [npm](https://www.npmjs.com/package/fast-fifo) · [home](https://github.com/mafintosh/fast-fifo) |
| `fast-glob` | 3.3.3 | MIT | Copyright (c) Denis Malinochkin | [npm](https://www.npmjs.com/package/fast-glob) · [home](mrmlnc/fast-glob) |
| `fast-uri` | 3.1.5 | BSD-3-Clause | Copyright (c) 2011-2021, Gary Court until https://github.com/garycourt/uri-js/commit/a1acf730b4bba3f1097c9f52e7d9d3aba8c | [npm](https://www.npmjs.com/package/fast-uri) · [home](https://github.com/fastify/fast-uri) |
| `fastq` | 1.20.1 | ISC | Copyright (c) 2015-2020, Matteo Collina <matteo.collina@gmail.com> | [npm](https://www.npmjs.com/package/fastq) · [home](https://github.com/mcollina/fastq#readme) |
| `fdir` | 6.5.0 | MIT | Copyright 2023 Abdullah Atta | [npm](https://www.npmjs.com/package/fdir) · [home](https://github.com/thecodrr/fdir#readme) |
| `fill-range` | 7.1.1 | MIT | Copyright (c) 2014-present, Jon Schlinkert. | [npm](https://www.npmjs.com/package/fill-range) · [home](https://github.com/jonschlinkert/fill-range) |
| `finalhandler` | 1.3.2 | MIT | Copyright (c) 2014-2022 Douglas Christopher Wilson <doug@somethingdoug.com> | [npm](https://www.npmjs.com/package/finalhandler) · [home](pillarjs/finalhandler) |
| `find-babel-config` | 2.1.2 | MIT | Copyright (c) 2016 Tommy Leunen <tommy.leunen@gmail.com> (tommyleunen.com) | [npm](https://www.npmjs.com/package/find-babel-config) · [home](https://github.com/tleunen/find-babel-config) |
| `find-my-way-ts` | 0.1.6 | MIT | Copyright (c) 2017-2019 Tomas Della Vedova | [npm](https://www.npmjs.com/package/find-my-way-ts) · [home](https://github.com/tim-smart/find-my-way-ts) |
| `find-up` | 5.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/find-up) · [home](sindresorhus/find-up) |
| `finity` | 0.5.4 | MIT | Copyright (c) 2015-present Nick Uraltsev | [npm](https://www.npmjs.com/package/finity) · [home](https://github.com/nickuraltsev/finity) |
| `flag-icons` | 7.5.0 | MIT | Copyright (c) 2013 Panayiotis Lipiridis | [npm](https://www.npmjs.com/package/flag-icons) · [home](https://github.com/lipis/flag-icons) |
| `flatbuffers` | 1.12.0 | SEE LICENSE IN LICENSE.txt | Copyright (c) the SEE LICENSE IN LICENSE.txt authors | [npm](https://www.npmjs.com/package/flatbuffers) · [home](https://google.github.io/flatbuffers/) |
| `flattie` | 1.1.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/flattie) · [home](lukeed/flattie) |
| `follow-redirects` | 1.16.0 | MIT | Copyright 2014–present Olivier Lalonde <olalonde@gmail.com>, James Talmage <james@talmage.io>, Ruben Verborgh | [npm](https://www.npmjs.com/package/follow-redirects) · [home](https://github.com/follow-redirects/follow-redirects) |
| `fontace` | 0.3.1 | MIT | Copyright (c) 2025 Chris Swithinbank | [npm](https://www.npmjs.com/package/fontace) · [home](https://github.com/delucis/fontace#readme) |
| `fontkit` | 2.0.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/fontkit) · [home](git://github.com/foliojs/fontkit) |
| `for-each` | 0.3.5 | MIT | Copyright (c) 2012 Raynos. | [npm](https://www.npmjs.com/package/for-each) · [home](https://github.com/Raynos/for-each) |
| `form-data` | 4.0.6 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/form-data) · [home](git://github.com/form-data/form-data) |
| `forwarded` | 0.2.0 | MIT | Copyright (c) 2014-2017 Douglas Christopher Wilson | [npm](https://www.npmjs.com/package/forwarded) · [home](jshttp/forwarded) |
| `fraction.js` | 5.3.4 | MIT | Copyright (c) 2025 Robert Eisele | [npm](https://www.npmjs.com/package/fraction.js) · [home](https://raw.org/article/rational-numbers-in-javascript/) |
| `framer-motion` | 8.5.5 | MIT | Copyright (c) 2018 Framer B.V. | [npm](https://www.npmjs.com/package/framer-motion) · [home](https://github.com/framer/motion/) |
| `fresh` | 0.5.2 | MIT | Copyright (c) 2012 TJ Holowaychuk <tj@vision-media.ca> | [npm](https://www.npmjs.com/package/fresh) · [home](jshttp/fresh) |
| `fs-extra` | 10.1.0 | MIT | Copyright (c) 2011-2017 JP Richardson | [npm](https://www.npmjs.com/package/fs-extra) · [home](https://github.com/jprichardson/node-fs-extra) |
| `fs-minipass` | 3.0.3 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/fs-minipass) · [home](https://github.com/npm/fs-minipass#readme) |
| `function-bind` | 1.1.2 | MIT | Copyright (c) 2013 Raynos. | [npm](https://www.npmjs.com/package/function-bind) · [home](https://github.com/Raynos/function-bind) |
| `function.prototype.name` | 1.2.0 | MIT | Copyright (c) 2016 Jordan Harband | [npm](https://www.npmjs.com/package/function.prototype.name) · [home](git://github.com/es-shims/Function.prototype.name) |
| `functions-have-names` | 1.2.3 | MIT | Copyright (c) 2019 Jordan Harband | [npm](https://www.npmjs.com/package/functions-have-names) · [home](https://github.com/inspect-js/functions-have-names#readme) |
| `fuzzysort` | 3.1.0 | MIT | Copyright (c) 2018 Stephen Kamenar | [npm](https://www.npmjs.com/package/fuzzysort) · [home](https://github.com/farzher/fuzzysort) |
| `gaxios` | 7.3.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/gaxios) · [home](https://github.com/googleapis/google-cloud-node/tree/main/core/packages/gaxios) |
| `gcp-metadata` | 8.1.4 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/gcp-metadata) · [home](https://github.com/googleapis/google-cloud-node/tree/main/core/packages/gcp-metadata) |
| `generator-function` | 2.0.1 | MIT | Copyright (c) 2015 Tiancheng “Timothy” Gu | [npm](https://www.npmjs.com/package/generator-function) · [home](https://github.com/TimothyGu/generator-function#readme) |
| `gensync` | 1.0.0-beta.2 | MIT | Copyright 2018 Logan Smyth <loganfsmyth@gmail.com> | [npm](https://www.npmjs.com/package/gensync) · [home](https://github.com/loganfsmyth/gensync) |
| `get-caller-file` | 2.0.5 | ISC | Copyright 2018 Stefan Penner | [npm](https://www.npmjs.com/package/get-caller-file) · [home](https://github.com/stefanpenner/get-caller-file#readme) |
| `get-east-asian-width` | 1.6.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/get-east-asian-width) · [home](sindresorhus/get-east-asian-width) |
| `get-intrinsic` | 1.3.0 | MIT | Copyright (c) 2020 Jordan Harband | [npm](https://www.npmjs.com/package/get-intrinsic) · [home](https://github.com/ljharb/get-intrinsic#readme) |
| `get-nonce` | 1.0.1 | MIT | Copyright (c) 2020 Anton Korzunov | [npm](https://www.npmjs.com/package/get-nonce) · [home](https://github.com/theKashey/get-nonce) |
| `get-port` | 7.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/get-port) · [home](sindresorhus/get-port) |
| `get-proto` | 1.0.1 | MIT | Copyright (c) 2025 Jordan Harband | [npm](https://www.npmjs.com/package/get-proto) · [home](https://github.com/ljharb/get-proto#readme) |
| `get-stream` | 8.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/get-stream) · [home](sindresorhus/get-stream) |
| `get-symbol-description` | 1.1.0 | MIT | Copyright (c) 2021 Inspect JS | [npm](https://www.npmjs.com/package/get-symbol-description) · [home](https://github.com/inspect-js/get-symbol-description#readme) |
| `ghostty-web` | 0.3.0 | MIT | Copyright (c) 2025 Coder | [npm](https://www.npmjs.com/package/ghostty-web) · [home](https://github.com/coder/ghostty-web#readme) |
| `github-from-package` | 0.0.0 | MIT | COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER | [npm](https://www.npmjs.com/package/github-from-package) · [home](https://github.com/substack/github-from-package) |
| `github-slugger` | 2.0.0 | ISC | Copyright (c) 2015, Dan Flettre <fletd01@yahoo.com> | [npm](https://www.npmjs.com/package/github-slugger) · [home](https://github.com/Flet/github-slugger) |
| `gitlab-ai-provider` | 6.11.1 | MIT | Copyright (c) 2011-present GitLab Inc. | [npm](https://www.npmjs.com/package/gitlab-ai-provider) · [home](https://gitlab.com/vglafirov/gitlab-ai-provider#readme) |
| `glob` | 14.0.3 | BlueOak-1.0.0 | copyright in it. | [npm](https://www.npmjs.com/package/glob) · [home](git@github.com:isaacs/node-glob) |
| `glob-parent` | 6.0.2 | ISC | Copyright (c) 2015, 2019 Elan Shanker, 2021 Blaine Bublitz <blaine.bublitz@gmail.com>, Eric Schoffstall <yo@contra.io> a | [npm](https://www.npmjs.com/package/glob-parent) · [home](gulpjs/glob-parent) |
| `glob-to-regexp` | 0.4.1 | BSD-2-Clause | Copyright (c) the BSD-2-Clause authors | [npm](https://www.npmjs.com/package/glob-to-regexp) · [home](https://github.com/fitzgen/glob-to-regexp) |
| `globalthis` | 1.0.4 | MIT | Copyright (c) 2016 Jordan Harband | [npm](https://www.npmjs.com/package/globalthis) · [home](git://github.com/ljharb/System.global) |
| `globby` | 11.0.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/globby) · [home](sindresorhus/globby) |
| `google-auth-library` | 10.5.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/google-auth-library) · [home](googleapis/google-auth-library-nodejs) |
| `google-logging-utils` | 1.2.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/google-logging-utils) · [home](https://github.com/googleapis/google-cloud-node/tree/main/core/packages/logging-utils) |
| `gopd` | 1.2.0 | MIT | Copyright (c) 2022 Jordan Harband | [npm](https://www.npmjs.com/package/gopd) · [home](https://github.com/ljharb/gopd#readme) |
| `graceful-fs` | 4.2.11 | ISC | Copyright (c) 2011-2022 Isaac Z. Schlueter, Ben Noordhuis, and Contributors | [npm](https://www.npmjs.com/package/graceful-fs) · [home](https://github.com/isaacs/node-graceful-fs) |
| `graphql-request` | 6.1.0 | MIT | Copyright (c) 2022 Jason Kuhrt | [npm](https://www.npmjs.com/package/graphql-request) · [home](https://github.com/jasonkuhrt/graphql-request) |
| `gray-matter` | 4.0.3 | MIT | Copyright (c) 2014-2018, Jon Schlinkert. | [npm](https://www.npmjs.com/package/gray-matter) · [home](https://github.com/jonschlinkert/gray-matter) |
| `gtoken` | 8.0.0 | MIT | Copyright (c) 2014 Ryan Seys | [npm](https://www.npmjs.com/package/gtoken) · [home](google/node-gtoken) |
| `guid-typescript` | 1.0.9 | ISC | Copyright (c) the ISC authors | [npm](https://www.npmjs.com/package/guid-typescript) · [home](https://github.com/NicolasDeveloper/guid-typescript) |
| `h3` | 2.0.1-rc.5 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/h3) · [home](https://h3.dev) |
| `has-bigints` | 1.1.0 | MIT | Copyright (c) 2019 Jordan Harband | [npm](https://www.npmjs.com/package/has-bigints) · [home](https://github.com/ljharb/has-bigints#readme) |
| `has-flag` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/has-flag) · [home](sindresorhus/has-flag) |
| `has-property-descriptors` | 1.0.2 | MIT | Copyright (c) 2022 Inspect JS | [npm](https://www.npmjs.com/package/has-property-descriptors) · [home](https://github.com/inspect-js/has-property-descriptors#readme) |
| `has-proto` | 1.2.0 | MIT | Copyright (c) 2022 Inspect JS | [npm](https://www.npmjs.com/package/has-proto) · [home](https://github.com/inspect-js/has-proto#readme) |
| `has-symbols` | 1.1.0 | MIT | Copyright (c) 2016 Jordan Harband | [npm](https://www.npmjs.com/package/has-symbols) · [home](https://github.com/ljharb/has-symbols#readme) |
| `has-tostringtag` | 1.0.2 | MIT | Copyright (c) 2021 Inspect JS | [npm](https://www.npmjs.com/package/has-tostringtag) · [home](https://github.com/inspect-js/has-tostringtag#readme) |
| `hasown` | 2.0.4 | MIT | Copyright (c) Jordan Harband and contributors | [npm](https://www.npmjs.com/package/hasown) · [home](https://github.com/inspect-js/hasOwn#readme) |
| `hast-util-embedded` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-embedded) · [home](syntax-tree/hast-util-embedded) |
| `hast-util-format` | 1.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-format) · [home](syntax-tree/hast-util-format) |
| `hast-util-from-html` | 2.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-from-html) · [home](syntax-tree/hast-util-from-html) |
| `hast-util-from-parse5` | 8.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-from-parse5) · [home](syntax-tree/hast-util-from-parse5) |
| `hast-util-has-property` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-has-property) · [home](syntax-tree/hast-util-has-property) |
| `hast-util-heading-rank` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-heading-rank) · [home](syntax-tree/hast-util-heading-rank) |
| `hast-util-is-body-ok-link` | 3.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-is-body-ok-link) · [home](https://github.com/rehypejs/rehype-minify/tree/main/packages/hast-util-is-body-ok-link) |
| `hast-util-is-element` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-is-element) · [home](syntax-tree/hast-util-is-element) |
| `hast-util-minify-whitespace` | 1.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-minify-whitespace) · [home](https://github.com/rehypejs/rehype-minify/tree/main/packages/hast-util-minify-whitespace) |
| `hast-util-parse-selector` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-parse-selector) · [home](syntax-tree/hast-util-parse-selector) |
| `hast-util-phrasing` | 3.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-phrasing) · [home](syntax-tree/hast-util-phrasing) |
| `hast-util-raw` | 9.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-raw) · [home](syntax-tree/hast-util-raw) |
| `hast-util-select` | 6.0.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-select) · [home](syntax-tree/hast-util-select) |
| `hast-util-to-estree` | 3.1.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-to-estree) · [home](syntax-tree/hast-util-to-estree) |
| `hast-util-to-html` | 9.0.5 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-to-html) · [home](syntax-tree/hast-util-to-html) |
| `hast-util-to-jsx-runtime` | 2.3.6 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-to-jsx-runtime) · [home](syntax-tree/hast-util-to-jsx-runtime) |
| `hast-util-to-parse5` | 8.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-to-parse5) · [home](syntax-tree/hast-util-to-parse5) |
| `hast-util-to-string` | 3.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-to-string) · [home](https://github.com/rehypejs/rehype-minify/tree/main/packages/hast-util-to-string) |
| `hast-util-to-text` | 4.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-to-text) · [home](syntax-tree/hast-util-to-text) |
| `hast-util-whitespace` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hast-util-whitespace) · [home](syntax-tree/hast-util-whitespace) |
| `hastscript` | 9.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/hastscript) · [home](syntax-tree/hastscript) |
| `heap-snapshot-toolkit` | 1.1.3 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/heap-snapshot-toolkit) · [home](https://github.com/nolanlawson/heap-snapshot-toolkit#readme) |
| `hey-listen` | 1.0.8 | MIT | Copyright (c) 2018 Popmotion | [npm](https://www.npmjs.com/package/hey-listen) · [home](https://github.com/Popmotion/hey-listen#readme) |
| `hono` | 4.10.7 | MIT | Copyright (c) 2021 - present, Yusuke Wada and Hono contributors | [npm](https://www.npmjs.com/package/hono) · [home](https://hono.dev) |
| `hono-openapi` | 1.1.2 | MIT | Copyright (c) 2024 Rhinobase | [npm](https://www.npmjs.com/package/hono-openapi) · [home](https://github.com/rhinobase/hono-openapi) |
| `hosted-git-info` | 9.0.3 | ISC | Copyright (c) 2015, Rebecca Turner | [npm](https://www.npmjs.com/package/hosted-git-info) · [home](https://github.com/npm/hosted-git-info) |
| `html-entities` | 2.3.3 | MIT | Copyright (c) 2021 Dulin Marat | [npm](https://www.npmjs.com/package/html-entities) · [home](https://github.com/mdevils/html-entities) |
| `html-escaper` | 3.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/html-escaper) · [home](https://github.com/WebReflection/html-escaper) |
| `html-minifier-terser` | 7.2.0 | MIT | Copyright (c) 2010-2019 Juriy "kangax" Zaytsev | [npm](https://www.npmjs.com/package/html-minifier-terser) · [home](https://terser.org/html-minifier-terser/) |
| `html-to-image` | 1.11.13 | MIT | Copyright (c) 2017-2025 W.Y. | [npm](https://www.npmjs.com/package/html-to-image) · [home](https://github.com/bubkoo/html-to-image#readme) |
| `html-to-text` | 9.0.5 | MIT | Portions Copyright (c) 2012-2019 werk85 <malte@werk85.de> | [npm](https://www.npmjs.com/package/html-to-text) · [home](https://github.com/html-to-text/node-html-to-text) |
| `html-void-elements` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/html-void-elements) · [home](wooorm/html-void-elements) |
| `html-whitespace-sensitive-tag-names` | 3.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/html-whitespace-sensitive-tag-names) · [home](https://github.com/rehypejs/rehype-minify/tree/main/packages/html-whitespace-sensitive-tag-names) |
| `htmlparser2` | 8.0.2 | MIT | Copyright 2010, 2011, Chris Winberry <chris@winberry.net>. All rights reserved. | [npm](https://www.npmjs.com/package/htmlparser2) · [home](git://github.com/fb55/htmlparser2) |
| `http-cache-semantics` | 4.2.0 | BSD-2-Clause | Copyright 2016-2018 Kornel Lesiński | [npm](https://www.npmjs.com/package/http-cache-semantics) · [home](https://github.com/kornelski/http-cache-semantics) |
| `http-errors` | 2.0.1 | MIT | Copyright (c) 2014 Jonathan Ong me@jongleberry.com | [npm](https://www.npmjs.com/package/http-errors) · [home](jshttp/http-errors) |
| `http-proxy-agent` | 7.0.2 | MIT | Copyright (c) 2013 Nathan Rajlich <nathan@tootallnate.net> | [npm](https://www.npmjs.com/package/http-proxy-agent) · [home](https://github.com/TooTallNate/proxy-agents) |
| `https-proxy-agent` | 7.0.6 | MIT | Copyright (c) 2013 Nathan Rajlich <nathan@tootallnate.net> | [npm](https://www.npmjs.com/package/https-proxy-agent) · [home](https://github.com/TooTallNate/proxy-agents) |
| `human-signals` | 5.0.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/human-signals) · [home](https://www.github.com/ehmicky/human-signals) |
| `i18n-iso-countries` | 7.14.0 | MIT | Copyright (c) 2016 widdix GmbH | [npm](https://www.npmjs.com/package/i18n-iso-countries) · [home](https://github.com/michaelwittig/node-i18n-iso-countries) |
| `i18next` | 23.16.8 | MIT | Copyright (c) 2024 i18next | [npm](https://www.npmjs.com/package/i18next) · [home](https://www.i18next.com) |
| `iconv-lite` | 0.7.3 | MIT | Copyright (c) 2011 Alexander Shtuchkin | [npm](https://www.npmjs.com/package/iconv-lite) · [home](https://github.com/pillarjs/iconv-lite) |
| `ieee754` | 1.2.1 | BSD-3-Clause | Copyright 2008 Fair Oaks Labs, Inc. | [npm](https://www.npmjs.com/package/ieee754) · [home](git://github.com/feross/ieee754) |
| `ignore` | 7.0.5 | MIT | Copyright (c) 2013 Kael Zhang <i@kael.me>, contributors | [npm](https://www.npmjs.com/package/ignore) · [home](git@github.com:kaelzhang/node-ignore) |
| `ignore-walk` | 8.0.0 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/ignore-walk) · [home](https://github.com/npm/ignore-walk) |
| `immer` | 11.1.4 | MIT | Copyright (c) 2017 Michel Weststrate | [npm](https://www.npmjs.com/package/immer) · [home](https://github.com/immerjs/immer#readme) |
| `import-local` | 3.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/import-local) · [home](sindresorhus/import-local) |
| `import-meta-resolve` | 4.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/import-meta-resolve) · [home](wooorm/import-meta-resolve) |
| `inherits` | 2.0.4 | ISC | Copyright (c) Isaac Z. Schlueter | [npm](https://www.npmjs.com/package/inherits) · [home](git://github.com/isaacs/inherits) |
| `ini` | 7.0.0 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/ini) · [home](https://github.com/npm/ini) |
| `inline-style-parser` | 0.2.7 | MIT | Copyright (c) 2012 TJ Holowaychuk <tj@vision-media.ca> | [npm](https://www.npmjs.com/package/inline-style-parser) · [home](https://github.com/remarkablemark/inline-style-parser) |
| `internal-slot` | 1.1.0 | MIT | Copyright (c) 2019 Jordan Harband | [npm](https://www.npmjs.com/package/internal-slot) · [home](https://github.com/ljharb/internal-slot#readme) |
| `internmap` | 2.0.3 | ISC | Copyright 2021 Mike Bostock | [npm](https://www.npmjs.com/package/internmap) · [home](https://github.com/mbostock/internmap/) |
| `ip-address` | 10.5.0 | MIT | Copyright (C) 2011 by Beau Gunderson | [npm](https://www.npmjs.com/package/ip-address) · [home](https://github.com/beaugunderson/ip-address) |
| `ipaddr.js` | 1.9.1 | MIT | Copyright (C) 2011-2017 whitequark <whitequark@whitequark.org> | [npm](https://www.npmjs.com/package/ipaddr.js) · [home](git://github.com/whitequark/ipaddr.js) |
| `is-alphabetical` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/is-alphabetical) · [home](wooorm/is-alphabetical) |
| `is-alphanumerical` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/is-alphanumerical) · [home](wooorm/is-alphanumerical) |
| `is-arguments` | 1.2.0 | MIT | Copyright (c) 2014 Jordan Harband | [npm](https://www.npmjs.com/package/is-arguments) · [home](https://github.com/inspect-js/is-arguments) |
| `is-array-buffer` | 3.0.5 | MIT | Copyright (c) 2015 Chen Gengyuan, Inspect JS | [npm](https://www.npmjs.com/package/is-array-buffer) · [home](https://github.com/inspect-js/is-array-buffer#readme) |
| `is-arrayish` | 0.3.4 | MIT | Copyright (c) 2015 JD Ballard | [npm](https://www.npmjs.com/package/is-arrayish) · [home](https://github.com/qix-/node-is-arrayish) |
| `is-async-function` | 2.1.1 | MIT | Copyright (c) 2021 Jordan Harband | [npm](https://www.npmjs.com/package/is-async-function) · [home](git://github.com/inspect-js/is-async-function) |
| `is-bigint` | 1.1.0 | MIT | Copyright (c) 2018 Jordan Harband | [npm](https://www.npmjs.com/package/is-bigint) · [home](https://github.com/inspect-js/is-bigint#readme) |
| `is-boolean-object` | 1.2.2 | MIT | Copyright (c) 2015 Jordan Harband | [npm](https://www.npmjs.com/package/is-boolean-object) · [home](git://github.com/inspect-js/is-boolean-object) |
| `is-callable` | 1.2.7 | MIT | Copyright (c) 2015 Jordan Harband | [npm](https://www.npmjs.com/package/is-callable) · [home](git://github.com/inspect-js/is-callable) |
| `is-core-module` | 2.16.2 | MIT | Copyright (c) 2014 Dave Justice | [npm](https://www.npmjs.com/package/is-core-module) · [home](https://github.com/inspect-js/is-core-module) |
| `is-data-view` | 1.0.2 | MIT | Copyright (c) 2024 Inspect JS | [npm](https://www.npmjs.com/package/is-data-view) · [home](https://github.com/inspect-js/is-data-view#readme) |
| `is-date-object` | 1.1.0 | MIT | Copyright (c) 2015 Jordan Harband | [npm](https://www.npmjs.com/package/is-date-object) · [home](git://github.com/inspect-js/is-date-object) |
| `is-decimal` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/is-decimal) · [home](wooorm/is-decimal) |
| `is-docker` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/is-docker) · [home](sindresorhus/is-docker) |
| `is-document.all` | 1.0.0 | MIT | Copyright (c) 2026 Inspect JS | [npm](https://www.npmjs.com/package/is-document.all) · [home](https://github.com/inspect-js/is-document.all#readme) |
| `is-electron` | 2.2.2 | MIT | Copyright (c) 2016-2018 Cheton Wu | [npm](https://www.npmjs.com/package/is-electron) · [home](https://github.com/cheton/is-electron) |
| `is-extendable` | 0.1.1 | MIT | Copyright (c) 2015, Jon Schlinkert. | [npm](https://www.npmjs.com/package/is-extendable) · [home](https://github.com/jonschlinkert/is-extendable) |
| `is-extglob` | 2.1.1 | MIT | Copyright (c) 2014-2016, Jon Schlinkert | [npm](https://www.npmjs.com/package/is-extglob) · [home](https://github.com/jonschlinkert/is-extglob) |
| `is-finalizationregistry` | 1.1.1 | MIT | Copyright (c) 2020 Inspect JS | [npm](https://www.npmjs.com/package/is-finalizationregistry) · [home](https://github.com/inspect-js/is-finalizationregistry#readme) |
| `is-fullwidth-code-point` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/is-fullwidth-code-point) · [home](sindresorhus/is-fullwidth-code-point) |
| `is-generator-function` | 1.1.2 | MIT | Copyright (c) 2014 Jordan Harband | [npm](https://www.npmjs.com/package/is-generator-function) · [home](git://github.com/inspect-js/is-generator-function) |
| `is-glob` | 4.0.3 | MIT | Copyright (c) 2014-2017, Jon Schlinkert. | [npm](https://www.npmjs.com/package/is-glob) · [home](https://github.com/micromatch/is-glob) |
| `is-hexadecimal` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/is-hexadecimal) · [home](wooorm/is-hexadecimal) |
| `is-inside-container` | 1.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/is-inside-container) · [home](sindresorhus/is-inside-container) |
| `is-map` | 2.0.3 | MIT | Copyright (c) 2019 Inspect JS | [npm](https://www.npmjs.com/package/is-map) · [home](https://github.com/inspect-js/is-map#readme) |
| `is-negative-zero` | 2.0.3 | MIT | Copyright (c) 2014 Jordan Harband | [npm](https://www.npmjs.com/package/is-negative-zero) · [home](https://github.com/inspect-js/is-negative-zero) |
| `is-number` | 7.0.0 | MIT | Copyright (c) 2014-present, Jon Schlinkert. | [npm](https://www.npmjs.com/package/is-number) · [home](https://github.com/jonschlinkert/is-number) |
| `is-number-object` | 1.1.1 | MIT | Copyright (c) 2015 Jordan Harband | [npm](https://www.npmjs.com/package/is-number-object) · [home](https://github.com/inspect-js/is-number-object#readme) |
| `is-plain-obj` | 4.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/is-plain-obj) · [home](sindresorhus/is-plain-obj) |
| `is-regex` | 1.2.1 | MIT | Copyright (c) 2014 Jordan Harband | [npm](https://www.npmjs.com/package/is-regex) · [home](https://github.com/inspect-js/is-regex) |
| `is-safe-filename` | 0.1.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/is-safe-filename) · [home](sindresorhus/is-safe-filename) |
| `is-set` | 2.0.3 | MIT | Copyright (c) 2019 Inspect JS | [npm](https://www.npmjs.com/package/is-set) · [home](https://github.com/inspect-js/is-set#readme) |
| `is-shared-array-buffer` | 1.0.4 | MIT | Copyright (c) 2021 Inspect JS | [npm](https://www.npmjs.com/package/is-shared-array-buffer) · [home](https://github.com/inspect-js/is-shared-array-buffer#readme) |
| `is-stream` | 1.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/is-stream) · [home](sindresorhus/is-stream) |
| `is-string` | 1.1.1 | MIT | Copyright (c) 2015 Jordan Harband | [npm](https://www.npmjs.com/package/is-string) · [home](git://github.com/inspect-js/is-string) |
| `is-symbol` | 1.1.1 | MIT | Copyright (c) 2015 Jordan Harband | [npm](https://www.npmjs.com/package/is-symbol) · [home](git://github.com/inspect-js/is-symbol) |
| `is-typed-array` | 1.1.15 | MIT | Copyright (c) 2015 Jordan Harband | [npm](https://www.npmjs.com/package/is-typed-array) · [home](git://github.com/inspect-js/is-typed-array) |
| `is-weakmap` | 2.0.2 | MIT | Copyright (c) 2019 Inspect JS | [npm](https://www.npmjs.com/package/is-weakmap) · [home](https://github.com/inspect-js/is-weakmap#readme) |
| `is-weakref` | 1.1.1 | MIT | Copyright (c) 2020 Inspect JS | [npm](https://www.npmjs.com/package/is-weakref) · [home](https://github.com/inspect-js/is-weakref#readme) |
| `is-weakset` | 2.0.4 | MIT | Copyright (c) 2019 Inspect JS | [npm](https://www.npmjs.com/package/is-weakset) · [home](https://github.com/inspect-js/is-weakset#readme) |
| `is-what` | 4.1.16 | MIT | Copyright (c) 2018 Luca Ban - Mesqueeb | [npm](https://www.npmjs.com/package/is-what) · [home](https://github.com/mesqueeb/is-what#readme) |
| `is-whitespace` | 0.3.0 | MIT | Copyright (c) 2014-2015 Jon Schlinkert | [npm](https://www.npmjs.com/package/is-whitespace) · [home](https://github.com/jonschlinkert/is-whitespace) |
| `is-wsl` | 3.1.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/is-wsl) · [home](sindresorhus/is-wsl) |
| `is64bit` | 2.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/is64bit) · [home](sindresorhus/is64bit) |
| `isarray` | 2.0.5 | MIT | Copyright (c) 2013 Julian Gruber <julian@juliangruber.com> | [npm](https://www.npmjs.com/package/isarray) · [home](https://github.com/juliangruber/isarray) |
| `isexe` | 4.0.0 | BlueOak-1.0.0 | copyright in it. | [npm](https://www.npmjs.com/package/isexe) · [home](https://github.com/isaacs/isexe) |
| `isomorphic-ws` | 5.0.0 | MIT | Copyright (c) 2018 Zejin Zhuang <heineiuo@gmail.com> | [npm](https://www.npmjs.com/package/isomorphic-ws) · [home](https://github.com/heineiuo/isomorphic-ws#readme) |
| `iterate-iterator` | 1.0.2 | MIT | Copyright (c) 2020 Jordan Harband | [npm](https://www.npmjs.com/package/iterate-iterator) · [home](https://github.com/ljharb/iterate-iterator#readme) |
| `iterate-value` | 1.0.2 | MIT | Copyright (c) 2019 Jordan Harband | [npm](https://www.npmjs.com/package/iterate-value) · [home](https://github.com/ljharb/iterate-value#readme) |
| `jiti` | 2.7.0 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/jiti) · [home](unjs/jiti) |
| `jose` | 6.0.11 | MIT | Copyright (c) 2018 Filip Skokan | [npm](https://www.npmjs.com/package/jose) · [home](https://github.com/panva/jose) |
| `js-base64` | 3.7.7 | BSD-3-Clause | Copyright (c) 2014, Dan Kogai | [npm](https://www.npmjs.com/package/js-base64) · [home](https://github.com/dankogai/js-base64) |
| `js-beautify` | 1.15.4 | MIT | Copyright (c) 2007-2018 Einar Lielmanis, Liam Newman, and contributors. | [npm](https://www.npmjs.com/package/js-beautify) · [home](https://beautifier.io/) |
| `js-cookie` | 3.0.8 | MIT | Copyright (c) 2018 Copyright 2018 Klaus Hartl, Fagner Brack, GitHub Contributors | [npm](https://www.npmjs.com/package/js-cookie) · [home](git://github.com/js-cookie/js-cookie) |
| `js-tokens` | 4.0.0 | MIT | Copyright (c) 2014, 2015, 2016, 2017, 2018 Simon Lydell | [npm](https://www.npmjs.com/package/js-tokens) · [home](lydell/js-tokens) |
| `js-yaml` | 3.15.1 | MIT | Copyright (C) 2011-2015 by Vitaly Puzrin | [npm](https://www.npmjs.com/package/js-yaml) · [home](https://github.com/nodeca/js-yaml) |
| `jsesc` | 3.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/jsesc) · [home](https://mths.be/jsesc) |
| `json-bigint` | 1.0.0 | MIT | Copyright (c) 2013 Andrey Sidorov | [npm](https://www.npmjs.com/package/json-bigint) · [home](git@github.com:sidorares/json-bigint) |
| `json-parse-even-better-errors` | 5.0.0 | MIT | Copyright 2017 Kat Marchán | [npm](https://www.npmjs.com/package/json-parse-even-better-errors) · [home](https://github.com/npm/json-parse-even-better-errors) |
| `json-schema` | 0.4.0 | (AFL-2.1 OR BSD-3-Clause) | Copyright (c) 2005-2015, The Dojo Foundation | [npm](https://www.npmjs.com/package/json-schema) · [home](http://github.com/kriszyp/json-schema) |
| `json-schema-to-ts` | 3.1.1 | MIT | Copyright (c) 2020 Thomas Aribart | [npm](https://www.npmjs.com/package/json-schema-to-ts) · [home](https://github.com/ThomasAribart/json-schema-to-ts#readme) |
| `json-schema-traverse` | 1.0.0 | MIT | Copyright (c) 2017 Evgeny Poberezkin | [npm](https://www.npmjs.com/package/json-schema-traverse) · [home](https://github.com/epoberezkin/json-schema-traverse#readme) |
| `json-schema-typed` | 8.0.2 | BSD-2-Clause | Original source code is copyright (c) 2019-2025 Remy Rylan | [npm](https://www.npmjs.com/package/json-schema-typed) · [home](https://github.com/RemyRylan/json-schema-typed/tree/main/dist/node) |
| `json-stringify-nice` | 1.1.4 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/json-stringify-nice) · [home](https://github.com/isaacs/json-stringify-nice) |
| `json-with-bigint` | 3.5.11 | MIT | Copyright (c) 2023 Ivan Korolenko | [npm](https://www.npmjs.com/package/json-with-bigint) · [home](https://github.com/Ivan-Korolenko/json-with-bigint) |
| `json5` | 2.2.3 | MIT | Copyright (c) 2012-2018 Aseem Kishore, and [others]. | [npm](https://www.npmjs.com/package/json5) · [home](http://json5.org/) |
| `jsonc-parser` | 3.3.1 | MIT | Copyright (c) Microsoft | [npm](https://www.npmjs.com/package/jsonc-parser) · [home](https://github.com/microsoft/node-jsonc-parser) |
| `jsonfile` | 4.0.0 | MIT | Copyright (c) 2012-2015, JP Richardson <jprichardson@gmail.com> | [npm](https://www.npmjs.com/package/jsonfile) · [home](git@github.com:jprichardson/node-jsonfile) |
| `jsonparse` | 1.3.1 | MIT | Copyright (c) 2012 Tim Caswell | [npm](https://www.npmjs.com/package/jsonparse) · [home](http://github.com/creationix/jsonparse) |
| `jsonwebtoken` | 9.0.3 | MIT | Copyright (c) 2015 Auth0, Inc. <support@auth0.com> (http://auth0.com) | [npm](https://www.npmjs.com/package/jsonwebtoken) · [home](https://github.com/auth0/node-jsonwebtoken) |
| `just-diff` | 6.0.2 | MIT | Copyright (c) 2016 angus croll | [npm](https://www.npmjs.com/package/just-diff) · [home](https://github.com/angus-c/just) |
| `just-diff-apply` | 5.5.0 | MIT | Copyright (c) 2016 angus croll | [npm](https://www.npmjs.com/package/just-diff-apply) · [home](https://github.com/angus-c/just) |
| `jwa` | 2.0.1 | MIT | Copyright (c) 2013 Brian J. Brennan | [npm](https://www.npmjs.com/package/jwa) · [home](git://github.com/brianloveswords/node-jwa) |
| `jws` | 4.0.1 | MIT | Copyright (c) 2013 Brian J. Brennan | [npm](https://www.npmjs.com/package/jws) · [home](git://github.com/brianloveswords/node-jws) |
| `katex` | 0.16.27 | MIT | Copyright (c) 2013-2020 Khan Academy and other contributors | [npm](https://www.npmjs.com/package/katex) · [home](https://katex.org) |
| `kind-of` | 6.0.3 | MIT | Copyright (c) 2014-2017, Jon Schlinkert. | [npm](https://www.npmjs.com/package/kind-of) · [home](https://github.com/jonschlinkert/kind-of) |
| `kleur` | 4.1.5 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/kleur) · [home](lukeed/kleur) |
| `klona` | 2.0.6 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/klona) · [home](lukeed/klona) |
| `kubernetes-types` | 1.30.0 | Apache-2.0 | Copyright (c) the Apache-2.0 authors | [npm](https://www.npmjs.com/package/kubernetes-types) · [home](https://github.com/silverlyra/kubernetes-types) |
| `lang-map` | 0.4.0 | MIT | Copyright (c) 2014-2015, Jon Schlinkert. | [npm](https://www.npmjs.com/package/lang-map) · [home](https://github.com/jonschlinkert/lang-map) |
| `language-map` | 1.5.0 | MIT | Copyright (c) 2014 Blake Embrey (hello@blakeembrey.com) | [npm](https://www.npmjs.com/package/language-map) · [home](https://github.com/blakeembrey/language-map) |
| `lazy-val` | 1.0.5 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/lazy-val) · [home](https://github.com/develar/lazy-val) |
| `leac` | 0.6.0 | MIT | Copyright (c) 2021-2022 KillyMXI <killy@mxii.eu.org> | [npm](https://www.npmjs.com/package/leac) · [home](https://github.com/mxxii/leac) |
| `locate-path` | 6.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/locate-path) · [home](sindresorhus/locate-path) |
| `lodash.escaperegexp` | 4.1.2 | MIT | Copyright jQuery Foundation and other contributors <https://jquery.org/> | [npm](https://www.npmjs.com/package/lodash.escaperegexp) · [home](https://lodash.com/) |
| `lodash.includes` | 4.3.0 | MIT | Copyright jQuery Foundation and other contributors <https://jquery.org/> | [npm](https://www.npmjs.com/package/lodash.includes) · [home](https://lodash.com/) |
| `lodash.isboolean` | 3.0.3 | MIT | Copyright 2012-2016 The Dojo Foundation <http://dojofoundation.org/> | [npm](https://www.npmjs.com/package/lodash.isboolean) · [home](https://lodash.com/) |
| `lodash.isequal` | 4.5.0 | MIT | Copyright JS Foundation and other contributors <https://js.foundation/> | [npm](https://www.npmjs.com/package/lodash.isequal) · [home](https://lodash.com/) |
| `lodash.isinteger` | 4.0.4 | MIT | Copyright jQuery Foundation and other contributors <https://jquery.org/> | [npm](https://www.npmjs.com/package/lodash.isinteger) · [home](https://lodash.com/) |
| `lodash.isnumber` | 3.0.3 | MIT | Copyright 2012-2016 The Dojo Foundation <http://dojofoundation.org/> | [npm](https://www.npmjs.com/package/lodash.isnumber) · [home](https://lodash.com/) |
| `lodash.isplainobject` | 4.0.6 | MIT | Copyright jQuery Foundation and other contributors <https://jquery.org/> | [npm](https://www.npmjs.com/package/lodash.isplainobject) · [home](https://lodash.com/) |
| `lodash.isstring` | 4.0.1 | MIT | Copyright 2012-2016 The Dojo Foundation <http://dojofoundation.org/> | [npm](https://www.npmjs.com/package/lodash.isstring) · [home](https://lodash.com/) |
| `lodash.once` | 4.1.1 | MIT | Copyright jQuery Foundation and other contributors <https://jquery.org/> | [npm](https://www.npmjs.com/package/lodash.once) · [home](https://lodash.com/) |
| `loglevelnext` | 6.0.0 | MPL-2.0 | Copyright (c) 2018 Andrew Powell | [npm](https://www.npmjs.com/package/loglevelnext) · [home](https://github.com/shellscape/loglevelnext) |
| `long` | 5.3.2 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/long) · [home](https://github.com/dcodeIO/long.js) |
| `longest-streak` | 3.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/longest-streak) · [home](wooorm/longest-streak) |
| `loose-envify` | 1.4.0 | MIT | Copyright (c) 2015 Andres Suarez <zertosh@gmail.com> | [npm](https://www.npmjs.com/package/loose-envify) · [home](https://github.com/zertosh/loose-envify) |
| `lower-case` | 2.0.2 | MIT | Copyright (c) 2014 Blake Embrey (hello@blakeembrey.com) | [npm](https://www.npmjs.com/package/lower-case) · [home](https://github.com/blakeembrey/change-case/tree/master/packages/lower-case#readme) |
| `lru-cache` | 11.5.2 | BlueOak-1.0.0 | copyright in it. | [npm](https://www.npmjs.com/package/lru-cache) · [home](ssh://git@github.com/isaacs/node-lru-cache) |
| `lru_map` | 0.4.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/lru_map) · [home](https://github.com/rsms/js-lru#readme) |
| `luxon` | 3.6.1 | MIT | Copyright 2019 JS Foundation and other contributors | [npm](https://www.npmjs.com/package/luxon) · [home](https://github.com/moment/luxon) |
| `magic-string` | 0.30.21 | MIT | Copyright 2018 Rich Harris | [npm](https://www.npmjs.com/package/magic-string) · [home](https://github.com/Rich-Harris/magic-string) |
| `magicast` | 0.3.5 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> and Anthony Fu <https://github.com/antfu> | [npm](https://www.npmjs.com/package/magicast) · [home](unjs/magicast) |
| `make-fetch-happen` | 15.0.6 | ISC | Copyright 2017-2022 (c) npm, Inc. | [npm](https://www.npmjs.com/package/make-fetch-happen) · [home](https://github.com/npm/make-fetch-happen) |
| `markdown-extensions` | 2.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/markdown-extensions) · [home](sindresorhus/markdown-extensions) |
| `markdown-table` | 3.0.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/markdown-table) · [home](wooorm/markdown-table) |
| `marked` | 17.0.6 | MIT | Copyright (c) 2018+, MarkedJS (https://github.com/markedjs/) | [npm](https://www.npmjs.com/package/marked) · [home](https://marked.js.org) |
| `marked-katex-extension` | 5.1.6 | MIT | Copyright (c) 2021 @markedjs | [npm](https://www.npmjs.com/package/marked-katex-extension) · [home](https://github.com/UziTech/marked-katex-extension#readme) |
| `marked-shiki` | 1.2.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/marked-shiki) · [home](https://github.com/bent10/marked-extensions/tree/main/packages/shiki) |
| `math-intrinsics` | 1.1.0 | MIT | Copyright (c) 2024 ECMAScript Shims | [npm](https://www.npmjs.com/package/math-intrinsics) · [home](https://github.com/es-shims/math-intrinsics#readme) |
| `md-to-react-email` | 5.0.0 | MIT | Copyright (c) 2023 Paul Ehikhuemen | [npm](https://www.npmjs.com/package/md-to-react-email) · [home](https://github.com/codeskills-dev/md-to-react-email) |
| `mdast-util-definitions` | 6.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-definitions) · [home](syntax-tree/mdast-util-definitions) |
| `mdast-util-directive` | 3.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-directive) · [home](syntax-tree/mdast-util-directive) |
| `mdast-util-find-and-replace` | 3.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-find-and-replace) · [home](syntax-tree/mdast-util-find-and-replace) |
| `mdast-util-from-markdown` | 2.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-from-markdown) · [home](syntax-tree/mdast-util-from-markdown) |
| `mdast-util-gfm` | 3.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-gfm) · [home](syntax-tree/mdast-util-gfm) |
| `mdast-util-gfm-autolink-literal` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-gfm-autolink-literal) · [home](syntax-tree/mdast-util-gfm-autolink-literal) |
| `mdast-util-gfm-footnote` | 2.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-gfm-footnote) · [home](syntax-tree/mdast-util-gfm-footnote) |
| `mdast-util-gfm-strikethrough` | 2.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-gfm-strikethrough) · [home](syntax-tree/mdast-util-gfm-strikethrough) |
| `mdast-util-gfm-table` | 2.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-gfm-table) · [home](syntax-tree/mdast-util-gfm-table) |
| `mdast-util-gfm-task-list-item` | 2.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-gfm-task-list-item) · [home](syntax-tree/mdast-util-gfm-task-list-item) |
| `mdast-util-mdx` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-mdx) · [home](syntax-tree/mdast-util-mdx) |
| `mdast-util-mdx-expression` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-mdx-expression) · [home](syntax-tree/mdast-util-mdx-expression) |
| `mdast-util-mdx-jsx` | 3.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-mdx-jsx) · [home](syntax-tree/mdast-util-mdx-jsx) |
| `mdast-util-mdxjs-esm` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-mdxjs-esm) · [home](syntax-tree/mdast-util-mdxjs-esm) |
| `mdast-util-phrasing` | 4.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-phrasing) · [home](syntax-tree/mdast-util-phrasing) |
| `mdast-util-to-hast` | 13.2.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-to-hast) · [home](syntax-tree/mdast-util-to-hast) |
| `mdast-util-to-markdown` | 2.1.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-to-markdown) · [home](syntax-tree/mdast-util-to-markdown) |
| `mdast-util-to-string` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mdast-util-to-string) · [home](syntax-tree/mdast-util-to-string) |
| `mdn-data` | 2.27.1 | CC0-1.0 | Copyright and Related Rights in the Work and the meaning and intended legal | [npm](https://www.npmjs.com/package/mdn-data) · [home](https://developer.mozilla.org) |
| `media-typer` | 0.3.0 | MIT | Copyright (c) 2014 Douglas Christopher Wilson | [npm](https://www.npmjs.com/package/media-typer) · [home](jshttp/media-typer) |
| `merge-anything` | 5.1.7 | MIT | Copyright (c) 2018 Luca Ban - Mesqueeb | [npm](https://www.npmjs.com/package/merge-anything) · [home](https://github.com/mesqueeb/merge-anything#readme) |
| `merge-descriptors` | 1.0.3 | MIT | Copyright (c) 2013 Jonathan Ong <me@jongleberry.com> | [npm](https://www.npmjs.com/package/merge-descriptors) · [home](sindresorhus/merge-descriptors) |
| `merge-stream` | 2.0.0 | MIT | Copyright (c) Stephen Sugden <me@stephensugden.com> (stephensugden.com) | [npm](https://www.npmjs.com/package/merge-stream) · [home](grncdr/merge-stream) |
| `merge2` | 1.4.1 | MIT | Copyright (c) 2014-2020 Teambition | [npm](https://www.npmjs.com/package/merge2) · [home](https://github.com/teambition/merge2) |
| `methods` | 1.1.2 | MIT | Copyright (c) 2013-2014 TJ Holowaychuk <tj@vision-media.ca> | [npm](https://www.npmjs.com/package/methods) · [home](jshttp/methods) |
| `micromark` | 4.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark) |
| `micromark-core-commonmark` | 2.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-core-commonmark) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-core-commonmark) |
| `micromark-extension-directive` | 3.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-extension-directive) · [home](micromark/micromark-extension-directive) |
| `micromark-extension-gfm` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-extension-gfm) · [home](micromark/micromark-extension-gfm) |
| `micromark-extension-gfm-autolink-literal` | 2.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-extension-gfm-autolink-literal) · [home](micromark/micromark-extension-gfm-autolink-literal) |
| `micromark-extension-gfm-footnote` | 2.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-extension-gfm-footnote) · [home](micromark/micromark-extension-gfm-footnote) |
| `micromark-extension-gfm-strikethrough` | 2.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-extension-gfm-strikethrough) · [home](micromark/micromark-extension-gfm-strikethrough) |
| `micromark-extension-gfm-table` | 2.1.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-extension-gfm-table) · [home](micromark/micromark-extension-gfm-table) |
| `micromark-extension-gfm-tagfilter` | 2.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-extension-gfm-tagfilter) · [home](micromark/micromark-extension-gfm-tagfilter) |
| `micromark-extension-gfm-task-list-item` | 2.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-extension-gfm-task-list-item) · [home](micromark/micromark-extension-gfm-task-list-item) |
| `micromark-extension-mdx-expression` | 3.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-extension-mdx-expression) · [home](https://github.com/micromark/micromark-extension-mdx-expression/tree/main/packages/micromark-extension-mdx-expression) |
| `micromark-extension-mdx-jsx` | 3.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-extension-mdx-jsx) · [home](micromark/micromark-extension-mdx-jsx) |
| `micromark-extension-mdx-md` | 2.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-extension-mdx-md) · [home](micromark/micromark-extension-mdx-md) |
| `micromark-extension-mdxjs` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-extension-mdxjs) · [home](micromark/micromark-extension-mdxjs) |
| `micromark-extension-mdxjs-esm` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-extension-mdxjs-esm) · [home](micromark/micromark-extension-mdxjs-esm) |
| `micromark-factory-destination` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-factory-destination) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-factory-destination) |
| `micromark-factory-label` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-factory-label) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-factory-label) |
| `micromark-factory-mdx-expression` | 2.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-factory-mdx-expression) · [home](https://github.com/micromark/micromark-extension-mdx-expression/tree/main/packages/micromark-factory-mdx-expression) |
| `micromark-factory-space` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-factory-space) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-factory-space) |
| `micromark-factory-title` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-factory-title) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-factory-title) |
| `micromark-factory-whitespace` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-factory-whitespace) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-factory-whitespace) |
| `micromark-util-character` | 2.1.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-util-character) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-util-character) |
| `micromark-util-chunked` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-util-chunked) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-util-chunked) |
| `micromark-util-classify-character` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-util-classify-character) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-util-classify-character) |
| `micromark-util-combine-extensions` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-util-combine-extensions) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-util-combine-extensions) |
| `micromark-util-decode-numeric-character-reference` | 2.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-util-decode-numeric-character-reference) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-util-decode-numeric-character-reference) |
| `micromark-util-decode-string` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-util-decode-string) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-util-decode-string) |
| `micromark-util-encode` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-util-encode) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-util-encode) |
| `micromark-util-events-to-acorn` | 2.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-util-events-to-acorn) · [home](https://github.com/micromark/micromark-extension-mdx-expression/tree/main/packages/micromark-util-events-to-acorn) |
| `micromark-util-html-tag-name` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-util-html-tag-name) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-util-html-tag-name) |
| `micromark-util-normalize-identifier` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-util-normalize-identifier) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-util-normalize-identifier) |
| `micromark-util-resolve-all` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-util-resolve-all) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-util-resolve-all) |
| `micromark-util-sanitize-uri` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-util-sanitize-uri) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-util-sanitize-uri) |
| `micromark-util-subtokenize` | 2.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-util-subtokenize) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-util-subtokenize) |
| `micromark-util-symbol` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-util-symbol) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-util-symbol) |
| `micromark-util-types` | 2.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/micromark-util-types) · [home](https://github.com/micromark/micromark/tree/main/packages/micromark-util-types) |
| `micromatch` | 4.0.8 | MIT | Copyright (c) 2014-present, Jon Schlinkert. | [npm](https://www.npmjs.com/package/micromatch) · [home](https://github.com/micromatch/micromatch) |
| `mime` | 4.1.0 | MIT | Copyright (c) 2023 Robert Kieffer | [npm](https://www.npmjs.com/package/mime) · [home](https://github.com/broofa/mime) |
| `mime-db` | 1.54.0 | MIT | Copyright (c) 2014 Jonathan Ong <me@jongleberry.com> | [npm](https://www.npmjs.com/package/mime-db) · [home](jshttp/mime-db) |
| `mime-types` | 3.0.2 | MIT | Copyright (c) 2014 Jonathan Ong <me@jongleberry.com> | [npm](https://www.npmjs.com/package/mime-types) · [home](jshttp/mime-types) |
| `mimic-fn` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mimic-fn) · [home](sindresorhus/mimic-fn) |
| `mimic-function` | 5.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mimic-function) · [home](sindresorhus/mimic-function) |
| `mimic-response` | 3.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mimic-response) · [home](sindresorhus/mimic-response) |
| `miniflare` | 4.20251118.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/miniflare) · [home](https://github.com/cloudflare/workers-sdk/tree/main/packages/miniflare#readme) |
| `minimatch` | 10.2.5 | BlueOak-1.0.0 | copyright in it. | [npm](https://www.npmjs.com/package/minimatch) · [home](git@github.com:isaacs/minimatch) |
| `minimist` | 1.2.8 | MIT | COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER | [npm](https://www.npmjs.com/package/minimist) · [home](https://github.com/minimistjs/minimist) |
| `minipass` | 7.1.3 | BlueOak-1.0.0 | copyright in it. | [npm](https://www.npmjs.com/package/minipass) · [home](https://github.com/isaacs/minipass) |
| `minipass-collect` | 2.0.1 | ISC | Copyright (c) 2019-2023 Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/minipass-collect) · [home](https://github.com/isaacs/minipass-collect) |
| `minipass-fetch` | 5.0.2 | MIT | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/minipass-fetch) · [home](https://github.com/npm/minipass-fetch) |
| `minipass-flush` | 1.0.7 | BlueOak-1.0.0 | copyright in it. | [npm](https://www.npmjs.com/package/minipass-flush) · [home](https://github.com/isaacs/minipass-flush) |
| `minipass-pipeline` | 1.2.4 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/minipass-pipeline) |
| `minipass-sized` | 2.0.0 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/minipass-sized) · [home](https://github.com/isaacs/minipass-sized) |
| `minizlib` | 3.1.0 | MIT | Copyright (c) 2017-2023 Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/minizlib) · [home](https://github.com/isaacs/minizlib) |
| `mitt` | 3.0.1 | MIT | Copyright (c) 2021 Jason Miller | [npm](https://www.npmjs.com/package/mitt) · [home](https://github.com/developit/mitt) |
| `mkdirp` | 0.5.6 | MIT | Copyright 2010 James Halliday (mail@substack.net) | [npm](https://www.npmjs.com/package/mkdirp) · [home](https://github.com/substack/node-mkdirp) |
| `mkdirp-classic` | 0.5.3 | MIT | Copyright (c) 2020 James Halliday (mail@substack.net) and Mathias Buus | [npm](https://www.npmjs.com/package/mkdirp-classic) · [home](https://github.com/mafintosh/mkdirp-classic) |
| `monaco-editor` | 0.57.0 | MIT | Copyright (c) 2016 - present Microsoft Corporation | [npm](https://www.npmjs.com/package/monaco-editor) · [home](https://github.com/microsoft/monaco-editor) |
| `morphdom` | 2.7.8 | MIT | Copyright (c) Patrick Steele-Idem <pnidem@gmail.com> (psteeleidem.com) | [npm](https://www.npmjs.com/package/morphdom) · [home](https://github.com/patrick-steele-idem/morphdom) |
| `motion` | 12.34.5 | MIT | Copyright (c) 2024 [Motion](https://motion.dev) B.V. | [npm](https://www.npmjs.com/package/motion) · [home](https://github.com/motiondivision/motion) |
| `motion-dom` | 12.34.3 | MIT | Copyright (c) 2024 [Motion](https://motion.dev) B.V. | [npm](https://www.npmjs.com/package/motion-dom) · [home](https://github.com/motiondivision/motion) |
| `motion-utils` | 12.29.2 | MIT | Copyright (c) 2024 [Motion](https://motion.dev) B.V. | [npm](https://www.npmjs.com/package/motion-utils) · [home](https://github.com/motiondivision/motion) |
| `mrmime` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/mrmime) · [home](lukeed/mrmime) |
| `ms` | 2.1.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/ms) · [home](vercel/ms) |
| `msedge-tts` | 2.0.7 | MIT | Copyright (c) 2023 Migushthe2nd | [npm](https://www.npmjs.com/package/msedge-tts) · [home](https://github.com/Migushthe2nd/MsEdgeTTS) |
| `msgpackr` | 2.0.5 | MIT | Copyright (c) 2020 Kris Zyp | [npm](https://www.npmjs.com/package/msgpackr) · [home](http://github.com/kriszyp/msgpackr) |
| `multicast-dns` | 7.2.5 | MIT | Copyright (c) 2015 Mathias Buus | [npm](https://www.npmjs.com/package/multicast-dns) · [home](https://github.com/mafintosh/multicast-dns) |
| `multipasta` | 0.2.8 | MIT | Copyright (c) 2023-present The Contributors | [npm](https://www.npmjs.com/package/multipasta) · [home](https://github.com/tim-smart/multipasta) |
| `mustache` | 4.2.0 | MIT | Copyright (c) 2009 Chris Wanstrath (Ruby) | [npm](https://www.npmjs.com/package/mustache) · [home](https://github.com/janl/mustache.js) |
| `nanoevents` | 7.0.1 | MIT | Copyright 2016 Andrey Sitnik <andrey@sitnik.ru> | [npm](https://www.npmjs.com/package/nanoevents) · [home](ai/nanoevents) |
| `nanoid` | 3.3.18 | MIT | Copyright 2017 Andrey Sitnik <andrey@sitnik.ru> | [npm](https://www.npmjs.com/package/nanoid) · [home](ai/nanoid) |
| `napi-build-utils` | 2.0.0 | MIT | Copyright (c) 2018 inspiredware | [npm](https://www.npmjs.com/package/napi-build-utils) · [home](https://github.com/inspiredware/napi-build-utils#readme) |
| `negotiator` | 1.0.0 | MIT | Copyright (c) 2012-2014 Federico Romero | [npm](https://www.npmjs.com/package/negotiator) · [home](jshttp/negotiator) |
| `neotraverse` | 0.6.18 | MIT | Copyright (c) 2010 James Halliday and contributors | [npm](https://www.npmjs.com/package/neotraverse) · [home](https://github.com/PuruVJ/neotraverse) |
| `nf3` | 0.1.12 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/nf3) · [home](unjs/nf3) |
| `nitro` | 3.0.1-alpha.1 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> and Nitro contributors | [npm](https://www.npmjs.com/package/nitro) · [home](https://nitro.build) |
| `nlcst-to-string` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/nlcst-to-string) · [home](syntax-tree/nlcst-to-string) |
| `no-case` | 3.0.4 | MIT | Copyright (c) 2014 Blake Embrey (hello@blakeembrey.com) | [npm](https://www.npmjs.com/package/no-case) · [home](https://github.com/blakeembrey/change-case/tree/master/packages/no-case#readme) |
| `node-abi` | 4.40.0 | MIT | Copyright (c) 2016 Lukas Geiger | [npm](https://www.npmjs.com/package/node-abi) · [home](https://github.com/electron/node-abi#readme) |
| `node-addon-api` | 7.1.1 | MIT | Copyright (c) 2017 [Node.js API collaborators](https://github.com/nodejs/node-addon-api#collaborators) | [npm](https://www.npmjs.com/package/node-addon-api) · [home](https://github.com/nodejs/node-addon-api) |
| `node-fetch` | 2.7.0 | MIT | Copyright (c) 2016 David Frank | [npm](https://www.npmjs.com/package/node-fetch) · [home](https://github.com/bitinn/node-fetch) |
| `node-gyp` | 12.4.0 | MIT | Copyright (c) 2012 Nathan Rajlich <nathan@tootallnate.net> | [npm](https://www.npmjs.com/package/node-gyp) · [home](git://github.com/nodejs/node-gyp) |
| `node-gyp-build` | 4.8.4 | MIT | Copyright (c) 2017 Mathias Buus | [npm](https://www.npmjs.com/package/node-gyp-build) · [home](https://github.com/prebuild/node-gyp-build) |
| `node-releases` | 2.0.53 | MIT | Copyright (c) 2017 Sergey Rubanov (https://github.com/chicoxyzzy) | [npm](https://www.npmjs.com/package/node-releases) · [home](https://github.com/chicoxyzzy/node-releases) |
| `nopt` | 9.0.0 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/nopt) · [home](https://github.com/npm/nopt) |
| `npm-bundled` | 5.0.0 | ISC | Copyright (c) npm, Inc. and Contributors | [npm](https://www.npmjs.com/package/npm-bundled) · [home](https://github.com/npm/npm-bundled) |
| `npm-install-checks` | 8.0.0 | BSD-2-Clause | Copyright (c) Robert Kowalski and Isaac Z. Schlueter ("Authors") | [npm](https://www.npmjs.com/package/npm-install-checks) · [home](https://github.com/npm/npm-install-checks) |
| `npm-normalize-package-bin` | 5.0.0 | ISC | Copyright (c) npm, Inc. | [npm](https://www.npmjs.com/package/npm-normalize-package-bin) · [home](https://github.com/npm/npm-normalize-package-bin) |
| `npm-package-arg` | 13.0.2 | ISC | Copyright (c) npm, Inc. | [npm](https://www.npmjs.com/package/npm-package-arg) · [home](https://github.com/npm/npm-package-arg) |
| `npm-packlist` | 10.0.4 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/npm-packlist) · [home](https://github.com/npm/npm-packlist) |
| `npm-pick-manifest` | 11.0.3 | ISC | Copyright (c) npm, Inc. | [npm](https://www.npmjs.com/package/npm-pick-manifest) · [home](https://github.com/npm/npm-pick-manifest) |
| `npm-registry-fetch` | 19.1.1 | ISC | Copyright npm, Inc. | [npm](https://www.npmjs.com/package/npm-registry-fetch) · [home](https://github.com/npm/npm-registry-fetch) |
| `npm-run-path` | 5.3.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/npm-run-path) · [home](sindresorhus/npm-run-path) |
| `nth-check` | 2.1.1 | BSD-2-Clause | Copyright (c) Felix Böhm | [npm](https://www.npmjs.com/package/nth-check) · [home](https://github.com/fb55/nth-check) |
| `object-assign` | 4.1.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/object-assign) · [home](sindresorhus/object-assign) |
| `object-hash` | 2.2.0 | MIT | Copyright (c) 2014 object-hash contributors | [npm](https://www.npmjs.com/package/object-hash) · [home](https://github.com/puleos/object-hash) |
| `object-inspect` | 1.13.4 | MIT | Copyright (c) 2013 James Halliday | [npm](https://www.npmjs.com/package/object-inspect) · [home](https://github.com/inspect-js/object-inspect) |
| `object-keys` | 1.1.1 | MIT | Copyright (C) 2013 Jordan Harband | [npm](https://www.npmjs.com/package/object-keys) · [home](git://github.com/ljharb/object-keys) |
| `object.assign` | 4.1.7 | MIT | Copyright (c) 2014 Jordan Harband | [npm](https://www.npmjs.com/package/object.assign) · [home](git://github.com/ljharb/object.assign) |
| `ofetch` | 2.0.0-alpha.3 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/ofetch) · [home](unjs/ofetch) |
| `ohash` | 2.0.12 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/ohash) · [home](unjs/ohash) |
| `oidc-token-hash` | 5.2.0 | MIT | Copyright (c) 2015 Filip Skokan | [npm](https://www.npmjs.com/package/oidc-token-hash) · [home](https://github.com/panva/oidc-token-hash) |
| `on-finished` | 2.4.1 | MIT | Copyright (c) 2013 Jonathan Ong <me@jongleberry.com> | [npm](https://www.npmjs.com/package/on-finished) · [home](jshttp/on-finished) |
| `once` | 1.4.0 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/once) · [home](git://github.com/isaacs/once) |
| `onetime` | 6.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/onetime) · [home](sindresorhus/onetime) |
| `oniguruma-parser` | 0.12.2 | MIT | Copyright (c) 2025-2026 Steven Levithan | [npm](https://www.npmjs.com/package/oniguruma-parser) · [home](https://github.com/slevithan/oniguruma-parser) |
| `oniguruma-to-es` | 4.3.6 | MIT | Copyright (c) 2024-2026 Steven Levithan | [npm](https://www.npmjs.com/package/oniguruma-to-es) · [home](https://github.com/slevithan/oniguruma-to-es) |
| `onnx-proto` | 4.0.4 | MIT | Copyright 2017 Christoph Koerner | [npm](https://www.npmjs.com/package/onnx-proto) · [home](https://github.com/chaosmail/onnx-proto) |
| `onnxruntime-common` | 1.14.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/onnxruntime-common) · [home](https://github.com/Microsoft/onnxruntime) |
| `onnxruntime-web` | 1.14.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/onnxruntime-web) · [home](https://github.com/Microsoft/onnxruntime) |
| `openai` | 5.11.0 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/openai) · [home](github:openai/openai-node) |
| `openid-client` | 5.6.4 | MIT | Copyright (c) 2016 Filip Skokan | [npm](https://www.npmjs.com/package/openid-client) · [home](https://github.com/panva/node-openid-client) |
| `opentui-spinner` | 0.0.7 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/opentui-spinner) · [home](https://github.com/msmps/opentui-spinner) |
| `own-keys` | 1.0.2 | MIT | Copyright (c) 2024 Jordan Harband | [npm](https://www.npmjs.com/package/own-keys) · [home](https://github.com/ljharb/own-keys#readme) |
| `oxc-minify` | 0.96.0 | MIT | Copyright (c) 2024-present VoidZero Inc. & Contributors | [npm](https://www.npmjs.com/package/oxc-minify) · [home](https://oxc.rs) |
| `oxc-transform` | 0.96.0 | MIT | Copyright (c) 2024-present VoidZero Inc. & Contributors | [npm](https://www.npmjs.com/package/oxc-transform) · [home](https://oxc.rs) |
| `p-defer` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/p-defer) · [home](sindresorhus/p-defer) |
| `p-limit` | 6.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/p-limit) · [home](sindresorhus/p-limit) |
| `p-locate` | 5.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/p-locate) · [home](sindresorhus/p-locate) |
| `p-map` | 7.0.6 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/p-map) · [home](sindresorhus/p-map) |
| `p-queue` | 8.1.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/p-queue) · [home](sindresorhus/p-queue) |
| `p-retry` | 4.6.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/p-retry) · [home](sindresorhus/p-retry) |
| `p-timeout` | 6.1.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/p-timeout) · [home](sindresorhus/p-timeout) |
| `package-manager-detector` | 1.8.0 | MIT | Copyright (c) 2020-PRESENT Anthony Fu <https://github.com/antfu> | [npm](https://www.npmjs.com/package/package-manager-detector) · [home](https://github.com/antfu-collective/package-manager-detector#readme) |
| `pacote` | 21.5.1 | ISC | Copyright (c) Isaac Z. Schlueter, Kat Marchán, npm, Inc., and Contributors | [npm](https://www.npmjs.com/package/pacote) · [home](https://github.com/npm/pacote) |
| `pagefind` | 1.5.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/pagefind) · [home](https://github.com/Pagefind/pagefind#readme) |
| `pako` | 0.2.9 | MIT | Copyright (C) 2014-2016 by Vitaly Puzrin | [npm](https://www.npmjs.com/package/pako) · [home](https://github.com/nodeca/pako) |
| `param-case` | 3.0.4 | MIT | Copyright (c) 2014 Blake Embrey (hello@blakeembrey.com) | [npm](https://www.npmjs.com/package/param-case) · [home](https://github.com/blakeembrey/change-case/tree/master/packages/param-case#readme) |
| `parse-conflict-json` | 5.0.1 | ISC | Copyright npm, Inc. | [npm](https://www.npmjs.com/package/parse-conflict-json) · [home](https://github.com/npm/parse-conflict-json) |
| `parse-entities` | 4.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/parse-entities) · [home](wooorm/parse-entities) |
| `parse-latin` | 7.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/parse-latin) · [home](wooorm/parse-latin) |
| `parse5` | 7.3.0 | MIT | Copyright (c) 2013-2019 Ivan Nikulin (ifaaan@gmail.com, https://github.com/inikulin) | [npm](https://www.npmjs.com/package/parse5) · [home](https://parse5.js.org) |
| `parse5-htmlparser2-tree-adapter` | 7.1.0 | MIT | Copyright (c) 2013-2019 Ivan Nikulin (ifaaan@gmail.com, https://github.com/inikulin) | [npm](https://www.npmjs.com/package/parse5-htmlparser2-tree-adapter) · [home](https://parse5.js.org) |
| `parseley` | 0.12.1 | MIT | Copyright (c) 2021-2022 KillyMXI <killy@mxii.eu.org> | [npm](https://www.npmjs.com/package/parseley) · [home](https://github.com/mxxii/parseley) |
| `parseurl` | 1.3.3 | MIT | Copyright (c) 2014 Jonathan Ong <me@jongleberry.com> | [npm](https://www.npmjs.com/package/parseurl) · [home](pillarjs/parseurl) |
| `partial-json` | 0.1.7 | MIT | Copyright (c) 2023 Promplate Dev Team | [npm](https://www.npmjs.com/package/partial-json) · [home](https://promplate.dev/partial-json-parser) |
| `pascal-case` | 3.1.2 | MIT | Copyright (c) 2014 Blake Embrey (hello@blakeembrey.com) | [npm](https://www.npmjs.com/package/pascal-case) · [home](https://github.com/blakeembrey/change-case/tree/master/packages/pascal-case#readme) |
| `path-exists` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/path-exists) · [home](sindresorhus/path-exists) |
| `path-key` | 3.1.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/path-key) · [home](sindresorhus/path-key) |
| `path-parse` | 1.0.7 | MIT | Copyright (c) 2015 Javier Blanco | [npm](https://www.npmjs.com/package/path-parse) · [home](https://github.com/jbgutierrez/path-parse#readme) |
| `path-scurry` | 3.0.0 | BlueOak-1.0.0 | copyright in it. | [npm](https://www.npmjs.com/package/path-scurry) · [home](https://github.com/isaacs/path-scurry) |
| `path-to-regexp` | 6.3.0 | MIT | Copyright (c) 2014 Blake Embrey (hello@blakeembrey.com) | [npm](https://www.npmjs.com/package/path-to-regexp) · [home](https://github.com/pillarjs/path-to-regexp) |
| `path-type` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/path-type) · [home](sindresorhus/path-type) |
| `pathe` | 2.0.3 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> - Daniel Roe <daniel@roe.dev> | [npm](https://www.npmjs.com/package/pathe) · [home](unjs/pathe) |
| `peberminta` | 0.9.0 | MIT | Copyright (c) 2021-2022 KillyMXI <killy@mxii.eu.org> | [npm](https://www.npmjs.com/package/peberminta) · [home](https://github.com/mxxii/peberminta) |
| `peerjs` | 1.5.5 | MIT | Copyright (c) 2015 Michelle Bu and Eric Zhang, http://peerjs.com | [npm](https://www.npmjs.com/package/peerjs) · [home](https://peerjs.com) |
| `peerjs-js-binarypack` | 2.1.0 | MIT | Copyright (c) 2012 Eric Zhang, http://binaryjs.com | [npm](https://www.npmjs.com/package/peerjs-js-binarypack) · [home](https://github.com/peers/js-binarypack) |
| `piccolore` | 0.1.3 | ISC | Copyright (c) the ISC authors | [npm](https://www.npmjs.com/package/piccolore) · [home](delucis/piccolore) |
| `picocolors` | 1.1.1 | ISC | Copyright (c) 2021-2024 Oleksii Raspopov, Kostiantyn Denysov, Anton Verinov | [npm](https://www.npmjs.com/package/picocolors) · [home](alexeyraspopov/picocolors) |
| `picomatch` | 4.0.5 | MIT | Copyright (c) 2017-present, Jon Schlinkert. | [npm](https://www.npmjs.com/package/picomatch) · [home](https://github.com/micromatch/picomatch) |
| `pkce-challenge` | 5.0.1 | MIT | Copyright (c) 2019 | [npm](https://www.npmjs.com/package/pkce-challenge) · [home](https://github.com/crouchcd/pkce-challenge#readme) |
| `pkg-dir` | 4.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/pkg-dir) · [home](sindresorhus/pkg-dir) |
| `pkg-up` | 3.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/pkg-up) · [home](sindresorhus/pkg-up) |
| `platform` | 1.3.6 | MIT | Copyright 2014-2020 Benjamin Tan | [npm](https://www.npmjs.com/package/platform) · [home](bestiejs/platform.js) |
| `playwright` | 1.64.0-alpha-1790635538000 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/playwright) · [home](https://playwright.dev) |
| `playwright-core` | 1.64.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/playwright-core) · [home](https://playwright.dev) |
| `possible-typed-array-names` | 1.1.0 | MIT | Copyright (c) 2024 Jordan Harband | [npm](https://www.npmjs.com/package/possible-typed-array-names) · [home](https://github.com/ljharb/possible-typed-array-names#readme) |
| `postcss` | 8.5.26 | MIT | Copyright 2013 Andrey Sitnik <andrey@sitnik.es> | [npm](https://www.npmjs.com/package/postcss) · [home](https://postcss.org/) |
| `postcss-css-variables` | 0.18.0 | MIT | Copyright 2015 Eric Eastwood <contact@ericeastwood.com> | [npm](https://www.npmjs.com/package/postcss-css-variables) · [home](https://github.com/MadLittleMods/postcss-css-variables) |
| `postcss-nested` | 6.2.0 | MIT | Copyright 2014 Andrey Sitnik <andrey@sitnik.ru> | [npm](https://www.npmjs.com/package/postcss-nested) · [home](postcss/postcss-nested) |
| `postcss-selector-parser` | 6.1.4 | MIT | Copyright (c) Ben Briggs <beneb.info@gmail.com> (http://beneb.info) | [npm](https://www.npmjs.com/package/postcss-selector-parser) · [home](https://github.com/postcss/postcss-selector-parser) |
| `postcss-value-parser` | 4.2.0 | MIT | Copyright (c) Bogdan Chadkin <trysound@yandex.ru> | [npm](https://www.npmjs.com/package/postcss-value-parser) · [home](https://github.com/TrySound/postcss-value-parser) |
| `postgres` | 3.4.7 | Unlicense | Copyright (c) the Unlicense authors | [npm](https://www.npmjs.com/package/postgres) · [home](https://github.com/porsager/postgres) |
| `preact` | 11.0.0-beta.0 | MIT | Copyright (c) 2015-present Jason Miller | [npm](https://www.npmjs.com/package/preact) · [home](https://preactjs.com) |
| `preact-render-to-string` | 6.6.5 | MIT | Copyright (c) 2015 Jason Miller | [npm](https://www.npmjs.com/package/preact-render-to-string) · [home](https://github.com/preactjs/preact-render-to-string) |
| `prebuild-install` | 7.1.3 | MIT | Copyright (c) 2015 Mathias Buus | [npm](https://www.npmjs.com/package/prebuild-install) · [home](https://github.com/prebuild/prebuild-install) |
| `prettier` | 3.9.10 | MIT | Copyright © James Long and contributors | [npm](https://www.npmjs.com/package/prettier) · [home](https://prettier.io) |
| `pretty` | 2.0.0 | MIT | Copyright (c) 2013-2015, 2017, Jon Schlinkert | [npm](https://www.npmjs.com/package/pretty) · [home](https://github.com/jonschlinkert/pretty) |
| `prismjs` | 1.30.0 | MIT | Copyright (c) 2012 Lea Verou | [npm](https://www.npmjs.com/package/prismjs) · [home](https://github.com/PrismJS/prism) |
| `proc-log` | 6.1.0 | ISC | Copyright (c) GitHub, Inc. | [npm](https://www.npmjs.com/package/proc-log) · [home](https://github.com/npm/proc-log) |
| `process` | 0.11.10 | MIT | Copyright (c) 2013 Roman Shtylman <shtylman@gmail.com> | [npm](https://www.npmjs.com/package/process) · [home](git://github.com/shtylman/node-process) |
| `proggy` | 4.0.0 | ISC | Copyright (c) GitHub, Inc. | [npm](https://www.npmjs.com/package/proggy) · [home](https://github.com/npm/proggy) |
| `promise-all-reject-late` | 1.0.1 | ISC | Copyright (c) Isaac Z. Schlueter | [npm](https://www.npmjs.com/package/promise-all-reject-late) |
| `promise-call-limit` | 3.0.2 | ISC | Copyright (c) Isaac Z. Schlueter | [npm](https://www.npmjs.com/package/promise-call-limit) · [home](https://github.com/isaacs/promise-call-limit) |
| `promise.allsettled` | 1.0.7 | MIT | Copyright (c) 2019 Jordan Harband | [npm](https://www.npmjs.com/package/promise.allsettled) · [home](https://github.com/es-shims/promise.allsettled#readme) |
| `prompts` | 2.4.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/prompts) · [home](terkelg/prompts) |
| `property-information` | 7.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/property-information) · [home](wooorm/property-information) |
| `proto-list` | 1.2.4 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/proto-list) · [home](https://github.com/isaacs/proto-list) |
| `protobufjs` | 7.6.5 | BSD-3-Clause | Copyright (c) 2016, Daniel Wirtz All rights reserved. | [npm](https://www.npmjs.com/package/protobufjs) · [home](https://protobufjs.github.io/protobuf.js/) |
| `proxy-addr` | 2.0.7 | MIT | Copyright (c) 2014-2016 Douglas Christopher Wilson | [npm](https://www.npmjs.com/package/proxy-addr) · [home](jshttp/proxy-addr) |
| `proxy-from-env` | 2.1.0 | MIT | Copyright (C) 2016-2018 Rob Wu <rob@robwu.nl> | [npm](https://www.npmjs.com/package/proxy-from-env) · [home](https://github.com/Rob--W/proxy-from-env#readme) |
| `pump` | 3.0.4 | MIT | Copyright (c) 2014 Mathias Buus | [npm](https://www.npmjs.com/package/pump) · [home](git://github.com/mafintosh/pump) |
| `pupa` | 3.3.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/pupa) · [home](sindresorhus/pupa) |
| `pure-rand` | 8.4.2 | MIT | Copyright (c) 2018 Nicolas DUBIEN | [npm](https://www.npmjs.com/package/pure-rand) · [home](https://github.com/dubzzz/pure-rand#readme) |
| `qs` | 6.15.3 | BSD-3-Clause | Copyright (c) 2014, Nathan LaFreniere and other [contributors](https://github.com/ljharb/qs/graphs/contributors) | [npm](https://www.npmjs.com/package/qs) · [home](https://github.com/ljharb/qs) |
| `queue-microtask` | 1.2.3 | MIT | Copyright (c) Feross Aboukhadijeh | [npm](https://www.npmjs.com/package/queue-microtask) · [home](https://github.com/feross/queue-microtask) |
| `radix3` | 1.1.2 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/radix3) · [home](unjs/radix3) |
| `range-parser` | 1.2.1 | MIT | Copyright (c) 2012-2014 TJ Holowaychuk <tj@vision-media.ca> | [npm](https://www.npmjs.com/package/range-parser) · [home](jshttp/range-parser) |
| `raw-body` | 2.5.3 | MIT | Copyright (c) 2013-2014 Jonathan Ong <me@jongleberry.com> | [npm](https://www.npmjs.com/package/raw-body) · [home](stream-utils/raw-body) |
| `rc` | 1.2.8 | (BSD-2-Clause OR MIT OR Apache-2.0) | Copyright (c) the (BSD-2-Clause OR MIT OR Apache-2.0) authors | [npm](https://www.npmjs.com/package/rc) · [home](https://github.com/dominictarr/rc) |
| `react` | 18.2.0 | MIT | Copyright (c) Facebook, Inc. and its affiliates. | [npm](https://www.npmjs.com/package/react) · [home](https://reactjs.org/) |
| `react-dom` | 18.2.0 | MIT | Copyright (c) Facebook, Inc. and its affiliates. | [npm](https://www.npmjs.com/package/react-dom) · [home](https://reactjs.org/) |
| `react-refresh` | 0.17.0 | MIT | Copyright (c) Meta Platforms, Inc. and affiliates. | [npm](https://www.npmjs.com/package/react-refresh) · [home](https://react.dev/) |
| `react-remove-scroll` | 2.5.5 | MIT | Copyright (c) 2017 Anton Korzunov | [npm](https://www.npmjs.com/package/react-remove-scroll) · [home](https://github.com/theKashey/react-remove-scroll) |
| `react-remove-scroll-bar` | 2.3.8 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/react-remove-scroll-bar) · [home](https://github.com/theKashey/react-remove-scroll-bar) |
| `react-router` | 6.16.0 | MIT | Copyright (c) React Training LLC 2015-2019 | [npm](https://www.npmjs.com/package/react-router) · [home](https://github.com/remix-run/react-router) |
| `react-router-dom` | 6.16.0 | MIT | Copyright (c) React Training LLC 2015-2019 | [npm](https://www.npmjs.com/package/react-router-dom) · [home](https://github.com/remix-run/react-router) |
| `react-style-singleton` | 2.2.3 | MIT | Copyright (c) 2017 Anton Korzunov | [npm](https://www.npmjs.com/package/react-style-singleton) · [home](https://github.com/theKashey/react-style-singleton#readme) |
| `read-cmd-shim` | 6.0.0 | ISC | Copyright (c) 2015, Rebecca Turner <me@re-becca.org> | [npm](https://www.npmjs.com/package/read-cmd-shim) · [home](https://github.com/npm/read-cmd-shim#readme) |
| `readable-stream` | 4.7.0 | MIT | Copyright Node.js contributors. All rights reserved. | [npm](https://www.npmjs.com/package/readable-stream) · [home](https://github.com/nodejs/readable-stream) |
| `readdirp` | 4.1.2 | MIT | Copyright (c) 2012-2019 Thorsten Lorenz, Paul Miller (https://paulmillr.com) | [npm](https://www.npmjs.com/package/readdirp) · [home](https://github.com/paulmillr/readdirp) |
| `recast` | 0.23.21 | MIT | Copyright (c) 2012 Ben Newman <bn@cs.stanford.edu> | [npm](https://www.npmjs.com/package/recast) · [home](http://github.com/benjamn/recast) |
| `recma-build-jsx` | 1.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/recma-build-jsx) · [home](https://github.com/mdx-js/recma) |
| `recma-jsx` | 1.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/recma-jsx) · [home](https://github.com/mdx-js/recma) |
| `recma-parse` | 1.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/recma-parse) · [home](https://github.com/mdx-js/recma) |
| `recma-stringify` | 1.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/recma-stringify) · [home](https://github.com/mdx-js/recma) |
| `reflect.getprototypeof` | 1.0.10 | MIT | Copyright (c) 2021 ECMAScript Shims | [npm](https://www.npmjs.com/package/reflect.getprototypeof) · [home](https://github.com/es-shims/Reflect.getPrototypeOf) |
| `regex` | 6.1.0 | MIT | Copyright (c) 2025 Steven Levithan | [npm](https://www.npmjs.com/package/regex) · [home](https://github.com/slevithan/regex) |
| `regex-recursion` | 6.0.2 | MIT | Copyright (c) 2025 Steven Levithan | [npm](https://www.npmjs.com/package/regex-recursion) · [home](https://github.com/slevithan/regex-recursion) |
| `regex-utilities` | 2.3.0 | MIT | Copyright (c) 2024 Steven Levithan | [npm](https://www.npmjs.com/package/regex-utilities) · [home](https://github.com/slevithan/regex-utilities) |
| `regexp.prototype.flags` | 1.5.4 | MIT | Copyright (C) 2014 Jordan Harband | [npm](https://www.npmjs.com/package/regexp.prototype.flags) · [home](git://github.com/es-shims/RegExp.prototype.flags) |
| `rehype` | 13.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/rehype) · [home](https://github.com/rehypejs/rehype) |
| `rehype-autolink-headings` | 7.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/rehype-autolink-headings) · [home](rehypejs/rehype-autolink-headings) |
| `rehype-expressive-code` | 0.41.7 | MIT | Copyright (c) 2023 Tibor Schiemann | [npm](https://www.npmjs.com/package/rehype-expressive-code) · [home](https://github.com/expressive-code/expressive-code) |
| `rehype-format` | 5.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/rehype-format) · [home](rehypejs/rehype-format) |
| `rehype-parse` | 9.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/rehype-parse) · [home](https://github.com/rehypejs/rehype) |
| `rehype-raw` | 7.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/rehype-raw) · [home](rehypejs/rehype-raw) |
| `rehype-recma` | 1.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/rehype-recma) · [home](https://github.com/mdx-js/recma) |
| `rehype-stringify` | 10.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/rehype-stringify) · [home](https://github.com/rehypejs/rehype) |
| `relateurl` | 0.2.7 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/relateurl) · [home](https://github.com/stevenvachon/relateurl) |
| `remark-directive` | 3.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/remark-directive) · [home](remarkjs/remark-directive) |
| `remark-gfm` | 4.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/remark-gfm) · [home](remarkjs/remark-gfm) |
| `remark-mdx` | 3.1.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/remark-mdx) · [home](https://mdxjs.com) |
| `remark-parse` | 11.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/remark-parse) · [home](https://remark.js.org) |
| `remark-rehype` | 11.1.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/remark-rehype) · [home](remarkjs/remark-rehype) |
| `remark-smartypants` | 3.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/remark-smartypants) · [home](https://github.com/silvenon/remark-smartypants#readme) |
| `remark-stringify` | 11.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/remark-stringify) · [home](https://remark.js.org) |
| `remeda` | 2.26.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/remeda) · [home](https://remedajs.com/) |
| `remend` | 1.3.0 | Apache-2.0 | Copyright 2023 Vercel, Inc. | [npm](https://www.npmjs.com/package/remend) · [home](https://streamdown.ai/docs/termination) |
| `require-from-string` | 2.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/require-from-string) · [home](floatdrop/require-from-string) |
| `reselect` | 4.1.8 | MIT | Copyright (c) 2015-2018 Reselect Contributors | [npm](https://www.npmjs.com/package/reselect) · [home](https://github.com/reduxjs/reselect) |
| `resolve` | 1.22.12 | MIT | Copyright (c) 2012 James Halliday | [npm](https://www.npmjs.com/package/resolve) · [home](ssh://github.com/browserify/resolve) |
| `resolve-cwd` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/resolve-cwd) · [home](sindresorhus/resolve-cwd) |
| `resolve-from` | 5.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/resolve-from) · [home](sindresorhus/resolve-from) |
| `restructure` | 3.0.2 | MIT | Copyright (c) 2015-present Devon Govett | [npm](https://www.npmjs.com/package/restructure) · [home](https://github.com/devongovett/restructure) |
| `retext` | 9.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/retext) · [home](https://github.com/retextjs/retext) |
| `retext-latin` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/retext-latin) · [home](https://github.com/retextjs/retext) |
| `retext-smartypants` | 6.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/retext-smartypants) · [home](retextjs/retext-smartypants) |
| `retext-stringify` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/retext-stringify) · [home](https://github.com/retextjs/retext) |
| `retry` | 0.13.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/retry) · [home](https://github.com/tim-kos/node-retry) |
| `reusify` | 1.1.0 | MIT | Copyright (c) 2015-2024 Matteo Collina | [npm](https://www.npmjs.com/package/reusify) · [home](https://github.com/mcollina/reusify#readme) |
| `rollup` | 4.62.4 | MIT | Copyright (c) 2017 [these people](https://github.com/rollup/rollup/graphs/contributors) | [npm](https://www.npmjs.com/package/rollup) · [home](https://rollupjs.org/) |
| `rou3` | 0.7.12 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/rou3) · [home](h3js/rou3) |
| `run-parallel` | 1.2.0 | MIT | Copyright (c) Feross Aboukhadijeh | [npm](https://www.npmjs.com/package/run-parallel) · [home](https://github.com/feross/run-parallel) |
| `s-js` | 0.4.9 | MIT | Copyright (c) 2017 Adam Haile | [npm](https://www.npmjs.com/package/s-js) · [home](https://github.com/adamhaile/S) |
| `safe-array-concat` | 1.1.4 | MIT | Copyright (c) 2023 Jordan Harband | [npm](https://www.npmjs.com/package/safe-array-concat) · [home](https://github.com/ljharb/safe-array-concat#readme) |
| `safe-buffer` | 5.2.1 | MIT | Copyright (c) Feross Aboukhadijeh | [npm](https://www.npmjs.com/package/safe-buffer) · [home](https://github.com/feross/safe-buffer) |
| `safe-push-apply` | 1.0.0 | MIT | Copyright (c) 2024 Jordan Harband | [npm](https://www.npmjs.com/package/safe-push-apply) · [home](https://github.com/ljharb/safe-push-apply#readme) |
| `safe-regex-test` | 1.1.0 | MIT | Copyright (c) 2022 Jordan Harband | [npm](https://www.npmjs.com/package/safe-regex-test) · [home](https://github.com/ljharb/safe-regex-test#readme) |
| `safer-buffer` | 2.1.2 | MIT | Copyright (c) 2018 Nikita Skovoroda <chalkerx@gmail.com> | [npm](https://www.npmjs.com/package/safer-buffer) · [home](https://github.com/ChALkeR/safer-buffer) |
| `sax` | 1.6.1 | BlueOak-1.0.0 | copyright in it. | [npm](https://www.npmjs.com/package/sax) · [home](ssh://git@github.com/isaacs/sax-js) |
| `scheduler` | 0.23.2 | MIT | Copyright (c) Facebook, Inc. and its affiliates. | [npm](https://www.npmjs.com/package/scheduler) · [home](https://reactjs.org/) |
| `sdp` | 3.2.2 | MIT | Copyright (c) 2017 Philipp Hancke | [npm](https://www.npmjs.com/package/sdp) · [home](https://github.com/fippo/sdp) |
| `section-matter` | 1.0.0 | MIT | Copyright (c) 2017, Jon Schlinkert. | [npm](https://www.npmjs.com/package/section-matter) · [home](https://github.com/jonschlinkert/section-matter) |
| `selderee` | 0.11.0 | MIT | Copyright (c) 2021-2022 KillyMXI <killy@mxii.eu.org> | [npm](https://www.npmjs.com/package/selderee) · [home](https://github.com/mxxii/selderee) |
| `semver` | 7.8.5 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/semver) · [home](https://github.com/npm/node-semver) |
| `send` | 0.19.2 | MIT | Copyright (c) 2012 TJ Holowaychuk | [npm](https://www.npmjs.com/package/send) · [home](pillarjs/send) |
| `seroval` | 1.3.2 | MIT | MIT License Copyright (c) 2025 Alexis Munsayac <alexis.munsayac@gmail.com> | [npm](https://www.npmjs.com/package/seroval) · [home](https://github.com/lxsmnsyc/seroval/tree/main/packages/seroval) |
| `seroval-plugins` | 1.3.3 | MIT | MIT License Copyright (c) 2025 Alexis Munsayac <alexis.munsayac@gmail.com> | [npm](https://www.npmjs.com/package/seroval-plugins) · [home](https://github.com/lxsmnsyc/seroval/tree/main/packages/plugins) |
| `serve-static` | 1.16.3 | MIT | Copyright (c) 2010 Sencha Inc. | [npm](https://www.npmjs.com/package/serve-static) · [home](expressjs/serve-static) |
| `set-function-length` | 1.2.2 | MIT | Copyright (c) Jordan Harband and contributors | [npm](https://www.npmjs.com/package/set-function-length) · [home](https://github.com/ljharb/set-function-length#readme) |
| `set-function-name` | 2.0.2 | MIT | Copyright (c) Jordan Harband and contributors | [npm](https://www.npmjs.com/package/set-function-name) · [home](https://github.com/ljharb/set-function-name#readme) |
| `set-proto` | 1.0.0 | MIT | Copyright (c) 2024 Jordan Harband | [npm](https://www.npmjs.com/package/set-proto) · [home](https://github.com/ljharb/set-proto#readme) |
| `setprototypeof` | 1.2.0 | ISC | Copyright (c) 2015, Wes Todd | [npm](https://www.npmjs.com/package/setprototypeof) · [home](https://github.com/wesleytodd/setprototypeof) |
| `sharp` | 0.32.6 | Apache-2.0 | Copyright [yyyy] [name of copyright owner] | [npm](https://www.npmjs.com/package/sharp) · [home](https://github.com/lovell/sharp) |
| `shebang-command` | 2.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/shebang-command) · [home](kevva/shebang-command) |
| `shebang-regex` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/shebang-regex) · [home](sindresorhus/shebang-regex) |
| `shiki` | 4.2.0 | MIT | Copyright (c) 2021 Pine Wu | [npm](https://www.npmjs.com/package/shiki) · [home](https://github.com/shikijs/shiki#readme) |
| `shikiji` | 0.6.13 | MIT | Copyright (c) 2021 Pine Wu | [npm](https://www.npmjs.com/package/shikiji) · [home](https://github.com/antfu/shikiji#readme) |
| `side-channel` | 1.1.1 | MIT | Copyright (c) 2019 Jordan Harband | [npm](https://www.npmjs.com/package/side-channel) · [home](https://github.com/ljharb/side-channel#readme) |
| `side-channel-list` | 1.0.1 | MIT | Copyright (c) 2024 Jordan Harband | [npm](https://www.npmjs.com/package/side-channel-list) · [home](https://github.com/ljharb/side-channel-list#readme) |
| `side-channel-map` | 1.0.1 | MIT | Copyright (c) 2024 Jordan Harband | [npm](https://www.npmjs.com/package/side-channel-map) · [home](https://github.com/ljharb/side-channel-map#readme) |
| `side-channel-weakmap` | 1.0.2 | MIT | Copyright (c) 2019 Jordan Harband | [npm](https://www.npmjs.com/package/side-channel-weakmap) · [home](https://github.com/ljharb/side-channel-weakmap#readme) |
| `signal-exit` | 4.1.0 | ISC | Copyright (c) the ISC authors | [npm](https://www.npmjs.com/package/signal-exit) · [home](https://github.com/tapjs/signal-exit) |
| `sigstore` | 4.1.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/sigstore) · [home](https://github.com/sigstore/sigstore-js/tree/main/packages/client#readme) |
| `simple-concat` | 1.0.1 | MIT | Copyright (c) Feross Aboukhadijeh | [npm](https://www.npmjs.com/package/simple-concat) · [home](https://github.com/feross/simple-concat) |
| `simple-get` | 4.0.1 | MIT | Copyright (c) Feross Aboukhadijeh | [npm](https://www.npmjs.com/package/simple-get) · [home](https://github.com/feross/simple-get) |
| `simple-swizzle` | 0.2.4 | MIT | Copyright (c) 2015 Josh Junon | [npm](https://www.npmjs.com/package/simple-swizzle) · [home](qix-/node-simple-swizzle) |
| `sisteransi` | 1.0.5 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/sisteransi) · [home](https://github.com/terkelg/sisteransi) |
| `sitemap` | 9.0.1 | MIT | Copyright (c) 2011 Eugene Kalinin | [npm](https://www.npmjs.com/package/sitemap) · [home](https://github.com/ekalinin/sitemap.js#readme) |
| `slash` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/slash) · [home](sindresorhus/slash) |
| `slice-ansi` | 5.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/slice-ansi) · [home](chalk/slice-ansi) |
| `smart-buffer` | 4.2.0 | MIT | Copyright (c) 2013-2017 Josh Glazebrook | [npm](https://www.npmjs.com/package/smart-buffer) · [home](https://github.com/JoshGlazebrook/smart-buffer/) |
| `smol-toml` | 1.8.0 | BSD-3-Clause | Copyright (c) Squirrel Chat et al., All rights reserved. | [npm](https://www.npmjs.com/package/smol-toml) · [home](github:squirrelchat/smol-toml) |
| `socket.io-client` | 4.8.3 | MIT | Copyright (c) 2014-present Guillermo Rauch and Socket.IO contributors | [npm](https://www.npmjs.com/package/socket.io-client) · [home](https://github.com/socketio/socket.io/tree/main/packages/socket.io-client#readme) |
| `socket.io-parser` | 4.2.7 | MIT | Copyright (c) 2014-present Guillermo Rauch and Socket.IO contributors | [npm](https://www.npmjs.com/package/socket.io-parser) · [home](https://github.com/socketio/socket.io/tree/main/packages/socket.io-client#readme) |
| `socks` | 2.8.9 | MIT | Copyright (c) 2013 Josh Glazebrook | [npm](https://www.npmjs.com/package/socks) · [home](https://github.com/JoshGlazebrook/socks/) |
| `socks-proxy-agent` | 8.0.5 | MIT | Copyright (c) 2013 Nathan Rajlich <nathan@tootallnate.net> | [npm](https://www.npmjs.com/package/socks-proxy-agent) · [home](https://github.com/TooTallNate/proxy-agents) |
| `solid-dismissible` | 0.1.1 | MIT | Copyright (c) 2023-2024 Jasmin Noetzli | [npm](https://www.npmjs.com/package/solid-dismissible) · [home](https://corvu.dev/docs/utilities/dismissible) |
| `solid-focus-trap` | 0.1.9 | MIT | Copyright (c) 2023-2025 Jasmin Noetzli | [npm](https://www.npmjs.com/package/solid-focus-trap) · [home](https://corvu.dev/docs/utilities/focus-trap) |
| `solid-js` | 1.9.10 | MIT | Copyright (c) 2016-2025 Ryan Carniato | [npm](https://www.npmjs.com/package/solid-js) · [home](https://solidjs.com) |
| `solid-list` | 0.3.0 | MIT | Copyright (c) 2023-2024 Jasmin Noetzli | [npm](https://www.npmjs.com/package/solid-list) · [home](https://corvu.dev/docs/utilities/list) |
| `solid-presence` | 0.2.0 | MIT | Copyright (c) 2023-2025 Jasmin Noetzli | [npm](https://www.npmjs.com/package/solid-presence) · [home](https://corvu.dev/docs/utilities/presence) |
| `solid-prevent-scroll` | 0.1.11 | MIT | Copyright (c) 2023-2025 Jasmin Noetzli | [npm](https://www.npmjs.com/package/solid-prevent-scroll) · [home](https://corvu.dev/docs/utilities/prevent-scroll) |
| `solid-refresh` | 0.6.3 | MIT | Copyright (c) 2020-2021 Ryan Carniato | [npm](https://www.npmjs.com/package/solid-refresh) · [home](https://github.com/solidjs/solid-refresh#readme) |
| `solid-stripe` | 0.8.1 | MIT | Copyright (c) 2022 Robert Soriano | [npm](https://www.npmjs.com/package/solid-stripe) · [home](https://github.com/wobsoriano/solid-stripe#readme) |
| `solid-transition-size` | 0.1.4 | MIT | Copyright (c) 2023-2024 Jasmin Noetzli | [npm](https://www.npmjs.com/package/solid-transition-size) · [home](https://corvu.dev/docs/utilities/transition-size) |
| `solid-use` | 0.9.1 | MIT | Copyright (c) 2025 Alexis Munsayac | [npm](https://www.npmjs.com/package/solid-use) · [home](https://github.com/lxsmnsyc/solid-use/tree/main/packages/solid-use) |
| `sort-keys` | 1.1.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/sort-keys) · [home](sindresorhus/sort-keys) |
| `sort-keys-length` | 1.0.1 | MIT | Copyright (c) Kevin Mårtensson | [npm](https://www.npmjs.com/package/sort-keys-length) · [home](kevva/sort-keys-length) |
| `source-map` | 0.6.1 | BSD-3-Clause | Copyright (c) 2009-2011, Mozilla Foundation and contributors | [npm](https://www.npmjs.com/package/source-map) · [home](https://github.com/mozilla/source-map) |
| `source-map-js` | 1.2.1 | BSD-3-Clause | Copyright (c) 2009-2011, Mozilla Foundation and contributors | [npm](https://www.npmjs.com/package/source-map-js) · [home](https://github.com/7rulnik/source-map-js) |
| `source-map-support` | 0.5.21 | MIT | Copyright (c) 2014 Evan Wallace | [npm](https://www.npmjs.com/package/source-map-support) · [home](https://github.com/evanw/node-source-map-support) |
| `space-separated-tokens` | 2.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/space-separated-tokens) · [home](wooorm/space-separated-tokens) |
| `spdx-exceptions` | 2.5.0 | CC-BY-3.0 | Copyright (c) the CC-BY-3.0 authors | [npm](https://www.npmjs.com/package/spdx-exceptions) · [home](kemitchell/spdx-exceptions.json) |
| `spdx-expression-parse` | 4.0.0 | MIT | Copyright (c) 2015 Kyle E. Mitchell & other authors listed in AUTHORS | [npm](https://www.npmjs.com/package/spdx-expression-parse) · [home](jslicense/spdx-expression-parse.js) |
| `spdx-license-ids` | 3.0.23 | CC0-1.0 | Copyright (c) the CC0-1.0 authors | [npm](https://www.npmjs.com/package/spdx-license-ids) · [home](jslicense/spdx-license-ids) |
| `sprintf-js` | 1.0.3 | BSD-3-Clause | Copyright (c) 2007-2014, Alexandru Marasteanu <hello [at) alexei (dot] ro> | [npm](https://www.npmjs.com/package/sprintf-js) · [home](https://github.com/alexei/sprintf.js) |
| `sql.js` | 1.14.1 | MIT | Copyright (c) 2017 sql.js authors (see AUTHORS) | [npm](https://www.npmjs.com/package/sql.js) · [home](http://github.com/sql-js/sql.js) |
| `srvx` | 0.9.8 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/srvx) · [home](https://srvx.h3.dev) |
| `ssri` | 13.0.1 | ISC | Copyright 2021 (c) npm, Inc. | [npm](https://www.npmjs.com/package/ssri) · [home](https://github.com/npm/ssri) |
| `sst` | 4.17.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/sst) · [home](https://github.com/anomalyco/sst) |
| `stackframe` | 1.3.4 | MIT | Copyright (c) 2017 Eric Wendelin and other contributors | [npm](https://www.npmjs.com/package/stackframe) · [home](https://www.stacktracejs.com) |
| `statuses` | 2.0.2 | MIT | Copyright (c) 2014 Jonathan Ong <me@jongleberry.com> | [npm](https://www.npmjs.com/package/statuses) · [home](jshttp/statuses) |
| `stop-iteration-iterator` | 1.1.0 | MIT | Copyright (c) 2023 Jordan Harband | [npm](https://www.npmjs.com/package/stop-iteration-iterator) · [home](https://github.com/ljharb/stop-iteration-iterator#readme) |
| `stoppable` | 1.1.0 | MIT | Copyright (c) 2017 Hunter Loftis <hunter@hunterloftis.com> | [npm](https://www.npmjs.com/package/stoppable) · [home](https://github.com/hunterloftis/stoppable) |
| `stream-browserify` | 3.0.0 | MIT | Copyright (c) James Halliday | [npm](https://www.npmjs.com/package/stream-browserify) · [home](https://github.com/browserify/stream-browserify) |
| `stream-replace-string` | 2.0.0 | MIT | Copyright (c) 2020 ChocolateLoverRaj | [npm](https://www.npmjs.com/package/stream-replace-string) · [home](https://github.com/ChocolateLoverRaj/stream-replace-string#readme) |
| `streamx` | 2.28.0 | MIT | Copyright (c) 2019 Mathias Buus | [npm](https://www.npmjs.com/package/streamx) · [home](https://github.com/mafintosh/streamx) |
| `string-width` | 7.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/string-width) · [home](sindresorhus/string-width) |
| `string.prototype.trim` | 1.2.11 | MIT | Copyright (c) 2015 Jordan Harband | [npm](https://www.npmjs.com/package/string.prototype.trim) · [home](git://github.com/es-shims/String.prototype.trim) |
| `string.prototype.trimend` | 1.0.10 | MIT | Copyright (c) 2017 Khaled Al-Ansari | [npm](https://www.npmjs.com/package/string.prototype.trimend) · [home](git://github.com/es-shims/String.prototype.trimEnd) |
| `string.prototype.trimstart` | 1.0.8 | MIT | Copyright (c) 2017 Khaled Al-Ansari | [npm](https://www.npmjs.com/package/string.prototype.trimstart) · [home](git://github.com/es-shims/String.prototype.trimStart) |
| `string_decoder` | 1.3.0 | MIT | Copyright Node.js contributors. All rights reserved. | [npm](https://www.npmjs.com/package/string_decoder) · [home](https://github.com/nodejs/string_decoder) |
| `stringify-entities` | 4.0.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/stringify-entities) · [home](wooorm/stringify-entities) |
| `strip-ansi` | 7.1.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/strip-ansi) · [home](chalk/strip-ansi) |
| `strip-bom-string` | 1.0.0 | MIT | Copyright (c) 2015, 2017, Jon Schlinkert | [npm](https://www.npmjs.com/package/strip-bom-string) · [home](https://github.com/jonschlinkert/strip-bom-string) |
| `strip-final-newline` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/strip-final-newline) · [home](sindresorhus/strip-final-newline) |
| `strip-json-comments` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/strip-json-comments) · [home](sindresorhus/strip-json-comments) |
| `stripe` | 18.0.0 | MIT | Copyright (C) 2011 Ask Bjørn Hansen | [npm](https://www.npmjs.com/package/stripe) · [home](https://github.com/stripe/stripe-node) |
| `stubborn-fs` | 2.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/stubborn-fs) · [home](github:fabiospampinato/stubborn-fs) |
| `stubborn-utils` | 1.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/stubborn-utils) · [home](github:fabiospampinato/stubborn-utils) |
| `style-to-js` | 1.1.21 | MIT | Copyright (c) 2020 Menglin "Mark" Xu <mark@remarkablemark.org> | [npm](https://www.npmjs.com/package/style-to-js) · [home](https://github.com/remarkablemark/style-to-js) |
| `style-to-object` | 1.0.14 | MIT | Copyright (c) 2017 Menglin "Mark" Xu <mark@remarkablemark.org> | [npm](https://www.npmjs.com/package/style-to-object) · [home](https://github.com/remarkablemark/style-to-object) |
| `superstruct` | 1.0.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/superstruct) · [home](git://github.com/ianstormtaylor/superstruct) |
| `supports-color` | 7.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/supports-color) · [home](chalk/supports-color) |
| `supports-preserve-symlinks-flag` | 1.0.0 | MIT | Copyright (c) 2022 Inspect JS | [npm](https://www.npmjs.com/package/supports-preserve-symlinks-flag) · [home](https://github.com/inspect-js/node-supports-preserve-symlinks-flag#readme) |
| `system-architecture` | 0.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/system-architecture) · [home](sindresorhus/system-architecture) |
| `tailwindcss` | 4.1.11 | MIT | Copyright (c) Tailwind Labs, Inc. | [npm](https://www.npmjs.com/package/tailwindcss) · [home](https://tailwindcss.com) |
| `tar` | 7.5.22 | BlueOak-1.0.0 | copyright in it. | [npm](https://www.npmjs.com/package/tar) · [home](https://github.com/isaacs/node-tar) |
| `tar-fs` | 3.1.3 | MIT | Copyright (c) 2014 Mathias Buus | [npm](https://www.npmjs.com/package/tar-fs) · [home](https://github.com/mafintosh/tar-fs) |
| `tar-stream` | 3.2.0 | MIT | Copyright (c) 2014 Mathias Buus | [npm](https://www.npmjs.com/package/tar-stream) · [home](https://github.com/mafintosh/tar-stream) |
| `teex` | 1.0.1 | MIT | Copyright (c) 2020 Mathias Buus | [npm](https://www.npmjs.com/package/teex) · [home](https://github.com/mafintosh/teex) |
| `terracotta` | 1.1.1 | MIT | Copyright (c) 2025 Alexis Munsayac | [npm](https://www.npmjs.com/package/terracotta) · [home](https://github.com/lxsmnsyc/terracotta/tree/main/packages/terracotta) |
| `terser` | 5.51.2 | BSD-2-Clause | Copyright 2012-2018 (c) Mihai Bazon <mihai.bazon@gmail.com> | [npm](https://www.npmjs.com/package/terser) · [home](https://terser.org) |
| `text-decoder` | 1.2.7 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/text-decoder) · [home](https://github.com/holepunchto/text-decoder#readme) |
| `thunky` | 1.1.0 | MIT | Copyright (c) 2018 Mathias Buus | [npm](https://www.npmjs.com/package/thunky) · [home](https://github.com/mafintosh/thunky#readme) |
| `tiny-inflate` | 1.0.3 | MIT | Copyright (c) 2015-present Devon Govett | [npm](https://www.npmjs.com/package/tiny-inflate) · [home](https://github.com/devongovett/tiny-inflate) |
| `tiny-invariant` | 1.3.3 | MIT | Copyright (c) 2019 Alexander Reardon | [npm](https://www.npmjs.com/package/tiny-invariant) · [home](https://github.com/alexreardon/tiny-invariant) |
| `tiny-typed-emitter` | 2.1.0 | MIT | Copyright (c) 2020 Zurab Benashvili (binier) <zura.bena@gmail.com> | [npm](https://www.npmjs.com/package/tiny-typed-emitter) · [home](https://github.com/binier/tiny-typed-emitter) |
| `tinyexec` | 0.3.2 | MIT | Copyright (c) 2024 Tinylibs | [npm](https://www.npmjs.com/package/tinyexec) · [home](https://github.com/tinylibs/tinyexec#readme) |
| `tinyglobby` | 0.2.17 | MIT | Copyright (c) 2024 Madeline Gurriarán | [npm](https://www.npmjs.com/package/tinyglobby) · [home](https://superchupu.dev/tinyglobby) |
| `titleize` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/titleize) · [home](sindresorhus/titleize) |
| `to-regex-range` | 5.0.1 | MIT | Copyright (c) 2015-present, Jon Schlinkert. | [npm](https://www.npmjs.com/package/to-regex-range) · [home](https://github.com/micromatch/to-regex-range) |
| `toad-cache` | 3.7.4 | MIT | Copyright (c) 2023 Igor Savin | [npm](https://www.npmjs.com/package/toad-cache) · [home](https://github.com/kibertoad/toad-cache) |
| `toidentifier` | 1.0.1 | MIT | Copyright (c) 2016 Douglas Christopher Wilson <doug@somethingdoug.com> | [npm](https://www.npmjs.com/package/toidentifier) · [home](component/toidentifier) |
| `toml` | 4.3.0 | MIT | Copyright (c) 2012 Michelle Tilley | [npm](https://www.npmjs.com/package/toml) · [home](git://github.com/BinaryMuse/toml-node) |
| `toolbeam-docs-theme` | 0.4.8 | MIT | Copyright (c) 2025 SST | [npm](https://www.npmjs.com/package/toolbeam-docs-theme) |
| `topojson-client` | 3.1.0 | ISC | Copyright 2012-2019 Michael Bostock | [npm](https://www.npmjs.com/package/topojson-client) · [home](https://github.com/topojson/topojson-client) |
| `tr46` | 0.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/tr46) · [home](https://github.com/Sebmaster/tr46.js#readme) |
| `tree-sitter-bash` | 0.25.0 | MIT | Copyright (c) 2017 Max Brunsfeld | [npm](https://www.npmjs.com/package/tree-sitter-bash) · [home](https://github.com/tree-sitter/tree-sitter-bash) |
| `tree-sitter-powershell` | 0.25.10 | MIT | Copyright (c) 2023 Airbus CERT | [npm](https://www.npmjs.com/package/tree-sitter-powershell) |
| `treeverse` | 3.0.0 | ISC | Copyright (c) npm, Inc. and Contributors | [npm](https://www.npmjs.com/package/treeverse) · [home](https://github.com/npm/treeverse) |
| `trim-lines` | 3.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/trim-lines) · [home](wooorm/trim-lines) |
| `trough` | 2.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/trough) · [home](wooorm/trough) |
| `ts-algebra` | 2.0.0 | MIT | Copyright (c) 2020 Thomas Aribart | [npm](https://www.npmjs.com/package/ts-algebra) · [home](https://github.com/ThomasAribart/ts-algebra#readme) |
| `tsconfck` | 3.1.6 | MIT | Copyright (c) 2021-present dominikg and [contributors](https://github.com/dominikg/tsconfck/graphs/contributors) | [npm](https://www.npmjs.com/package/tsconfck) · [home](https://github.com/dominikg/tsconfck/tree/main/packages/tsconfck#readme) |
| `tslib` | 2.8.1 | 0BSD | Copyright (c) the 0BSD authors | [npm](https://www.npmjs.com/package/tslib) · [home](https://www.typescriptlang.org/) |
| `tsscmp` | 1.0.6 | MIT | Copyright (c) 2016 | [npm](https://www.npmjs.com/package/tsscmp) · [home](https://github.com/suryagh/tsscmp) |
| `tuf-js` | 4.1.0 | MIT | Copyright (c) 2022 GitHub and the TUF Contributors | [npm](https://www.npmjs.com/package/tuf-js) · [home](https://github.com/theupdateframework/tuf-js/tree/main/packages/client#readme) |
| `tunnel` | 0.0.6 | MIT | Copyright (c) 2012 Koichi Kobayashi | [npm](https://www.npmjs.com/package/tunnel) · [home](https://github.com/koichik/node-tunnel/) |
| `tunnel-agent` | 0.6.0 | Apache-2.0 | Copyright (c) the Apache-2.0 authors | [npm](https://www.npmjs.com/package/tunnel-agent) · [home](https://github.com/mikeal/tunnel-agent) |
| `turndown` | 7.2.0 | MIT | Copyright (c) 2017 Dom Christie | [npm](https://www.npmjs.com/package/turndown) · [home](https://github.com/mixmark-io/turndown) |
| `tw-to-css` | 0.0.12 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/tw-to-css) · [home](https://github.com/vinicoder/tw-to-css#readme) |
| `type-fest` | 4.41.0 | (MIT OR CC0-1.0) | Copyright (c) the (MIT OR CC0-1.0) authors | [npm](https://www.npmjs.com/package/type-fest) · [home](sindresorhus/type-fest) |
| `type-is` | 1.6.18 | MIT | Copyright (c) 2014 Jonathan Ong <me@jongleberry.com> | [npm](https://www.npmjs.com/package/type-is) · [home](jshttp/type-is) |
| `typed-array-buffer` | 1.0.3 | MIT | Copyright (c) 2023 Jordan Harband | [npm](https://www.npmjs.com/package/typed-array-buffer) · [home](https://github.com/inspect-js/typed-array-buffer#readme) |
| `typed-array-byte-length` | 1.0.3 | MIT | Copyright (c) 2020 Inspect JS | [npm](https://www.npmjs.com/package/typed-array-byte-length) · [home](https://github.com/inspect-js/typed-array-byte-length#readme) |
| `typed-array-byte-offset` | 1.0.4 | MIT | Copyright (c) 2020 Inspect JS | [npm](https://www.npmjs.com/package/typed-array-byte-offset) · [home](https://github.com/inspect-js/typed-array-byte-offset#readme) |
| `typed-array-length` | 1.0.8 | MIT | Copyright (c) 2020 Inspect JS | [npm](https://www.npmjs.com/package/typed-array-length) · [home](https://github.com/inspect-js/typed-array-length#readme) |
| `typescript` | 6.0.3 | Apache-2.0 | Copyright (c) the Apache-2.0 authors | [npm](https://www.npmjs.com/package/typescript) · [home](https://www.typescriptlang.org/) |
| `uint8array-extras` | 1.5.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/uint8array-extras) · [home](sindresorhus/uint8array-extras) |
| `ultrahtml` | 1.7.0 | MIT | MIT License Copyright (c) 2022 Nate Moore | [npm](https://www.npmjs.com/package/ultrahtml) · [home](https://github.com/natemoo-re/ultrahtml#README) |
| `unbox-primitive` | 1.1.0 | MIT | Copyright (c) 2019 Jordan Harband | [npm](https://www.npmjs.com/package/unbox-primitive) · [home](https://github.com/ljharb/unbox-primitive#readme) |
| `uncrypto` | 0.1.3 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/uncrypto) · [home](unjs/uncrypto) |
| `undici` | 8.10.0 | MIT | Copyright (c) Matteo Collina and Undici contributors | [npm](https://www.npmjs.com/package/undici) · [home](https://undici.nodejs.org) |
| `undici-types` | 7.16.0 | MIT | Copyright (c) Matteo Collina and Undici contributors | [npm](https://www.npmjs.com/package/undici-types) · [home](https://undici.nodejs.org) |
| `unenv` | 2.0.0-rc.24 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/unenv) · [home](unjs/unenv) |
| `unicode-properties` | 1.4.1 | MIT | Copyright 2018 | [npm](https://www.npmjs.com/package/unicode-properties) · [home](https://github.com/devongovett/unicode-properties) |
| `unicode-trie` | 2.0.0 | MIT | Copyright 2018 | [npm](https://www.npmjs.com/package/unicode-trie) · [home](https://github.com/devongovett/unicode-trie) |
| `unified` | 11.0.5 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/unified) · [home](https://unifiedjs.com) |
| `unifont` | 0.5.2 | MIT | Copyright (c) 2024 Daniel Roe | [npm](https://www.npmjs.com/package/unifont) · [home](https://github.com/unjs/unifont) |
| `unist-util-find-after` | 5.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/unist-util-find-after) · [home](syntax-tree/unist-util-find-after) |
| `unist-util-is` | 6.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/unist-util-is) · [home](syntax-tree/unist-util-is) |
| `unist-util-modify-children` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/unist-util-modify-children) · [home](syntax-tree/unist-util-modify-children) |
| `unist-util-position` | 5.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/unist-util-position) · [home](syntax-tree/unist-util-position) |
| `unist-util-position-from-estree` | 2.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/unist-util-position-from-estree) · [home](syntax-tree/unist-util-position-from-estree) |
| `unist-util-remove-position` | 5.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/unist-util-remove-position) · [home](syntax-tree/unist-util-remove-position) |
| `unist-util-stringify-position` | 4.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/unist-util-stringify-position) · [home](syntax-tree/unist-util-stringify-position) |
| `unist-util-visit` | 5.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/unist-util-visit) · [home](syntax-tree/unist-util-visit) |
| `unist-util-visit-children` | 3.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/unist-util-visit-children) · [home](syntax-tree/unist-util-visit-children) |
| `unist-util-visit-parents` | 6.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/unist-util-visit-parents) · [home](syntax-tree/unist-util-visit-parents) |
| `universal-github-app-jwt` | 2.2.2 | MIT | Copyright (c) 2019 Gregor Martynus | [npm](https://www.npmjs.com/package/universal-github-app-jwt) · [home](github:gr2m/universal-github-app-jwt) |
| `universal-user-agent` | 7.0.3 | ISC | Copyright (c) 2018-2021, Gregor Martynus (https://github.com/gr2m) | [npm](https://www.npmjs.com/package/universal-user-agent) · [home](github:gr2m/universal-user-agent) |
| `universalify` | 2.0.1 | MIT | Copyright (c) 2017, Ryan Zimmerman <opensrc@ryanzim.com> | [npm](https://www.npmjs.com/package/universalify) · [home](https://github.com/RyanZim/universalify#readme) |
| `unpipe` | 1.0.0 | MIT | Copyright (c) 2015 Douglas Christopher Wilson <doug@somethingdoug.com> | [npm](https://www.npmjs.com/package/unpipe) · [home](stream-utils/unpipe) |
| `unstorage` | 2.0.0-alpha.7 | MIT | Copyright (c) Pooya Parsa <pooya@pi0.io> | [npm](https://www.npmjs.com/package/unstorage) · [home](https://unstorage.unjs.io) |
| `unused-filename` | 4.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/unused-filename) · [home](sindresorhus/unused-filename) |
| `update-browserslist-db` | 1.3.1 | MIT | Copyright 2022 Andrey Sitnik <andrey@sitnik.es> and other contributors | [npm](https://www.npmjs.com/package/update-browserslist-db) · [home](browserslist/update-db) |
| `use-callback-ref` | 1.3.3 | MIT | Copyright (c) 2017 Anton Korzunov | [npm](https://www.npmjs.com/package/use-callback-ref) · [home](https://github.com/theKashey/use-callback-ref/) |
| `use-sidecar` | 1.1.3 | MIT | Copyright (c) 2017 Anton Korzunov | [npm](https://www.npmjs.com/package/use-sidecar) · [home](https://github.com/theKashey/use-sidecar) |
| `util-deprecate` | 1.0.2 | MIT | Copyright (c) 2014 Nathan Rajlich <nathan@tootallnate.net> | [npm](https://www.npmjs.com/package/util-deprecate) · [home](https://github.com/TooTallNate/util-deprecate) |
| `utils-merge` | 1.0.1 | MIT | Copyright (c) 2013-2017 Jared Hanson | [npm](https://www.npmjs.com/package/utils-merge) · [home](git://github.com/jaredhanson/utils-merge) |
| `uuid` | 14.0.1 | MIT | Copyright (c) 2010-2020 Robert Kieffer and other contributors | [npm](https://www.npmjs.com/package/uuid) · [home](https://github.com/uuidjs/uuid) |
| `validate-npm-package-name` | 7.0.2 | ISC | Copyright (c) 2015, npm, Inc | [npm](https://www.npmjs.com/package/validate-npm-package-name) · [home](https://github.com/npm/validate-npm-package-name) |
| `vary` | 1.1.2 | MIT | Copyright (c) 2014-2017 Douglas Christopher Wilson | [npm](https://www.npmjs.com/package/vary) · [home](jshttp/vary) |
| `venice-ai-sdk-provider` | 2.1.1 | Apache-2.0 | copyright notice that is included in or attached to the work | [npm](https://www.npmjs.com/package/venice-ai-sdk-provider) · [home](https://github.com/dpuyosa/venice-ai-sdk-provider) |
| `vfile` | 6.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/vfile) · [home](vfile/vfile) |
| `vfile-location` | 5.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/vfile-location) · [home](vfile/vfile-location) |
| `vfile-message` | 4.0.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/vfile-message) · [home](vfile/vfile-message) |
| `vite` | 7.1.4 | MIT | Copyright (c) 2019-present, VoidZero Inc. and Vite contributors | [npm](https://www.npmjs.com/package/vite) · [home](https://vite.dev) |
| `vite-plugin-dynamic-import` | 1.6.0 | MIT | Copyright (c) 2022 vite-plugin | [npm](https://www.npmjs.com/package/vite-plugin-dynamic-import) · [home](https://github.com/vite-plugin/vite-plugin-dynamic-import) |
| `vite-plugin-solid` | 2.11.10 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/vite-plugin-solid) · [home](https://github.com/solidjs/vite-plugin-solid#readme) |
| `vitefu` | 1.1.3 | MIT | Copyright (c) 2026 Bjorn and Dominik | [npm](https://www.npmjs.com/package/vitefu) · [home](https://github.com/svitejs/vitefu) |
| `vscode-jsonrpc` | 8.2.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/vscode-jsonrpc) · [home](https://github.com/Microsoft/vscode-languageserver-node) |
| `vscode-languageserver-types` | 3.17.5 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/vscode-languageserver-types) · [home](https://github.com/Microsoft/vscode-languageserver-node) |
| `walk-up-path` | 4.0.0 | ISC | Copyright (c) 2020-2023 Isaac Z. Schlueter | [npm](https://www.npmjs.com/package/walk-up-path) · [home](https://github.com/isaacs/walk-up-path) |
| `web-namespaces` | 2.0.1 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/web-namespaces) · [home](wooorm/web-namespaces) |
| `web-tree-sitter` | 0.25.10 | MIT | Copyright (c) 2018-2024 Max Brunsfeld | [npm](https://www.npmjs.com/package/web-tree-sitter) · [home](https://github.com/tree-sitter/tree-sitter) |
| `webidl-conversions` | 3.0.1 | BSD-2-Clause | Copyright (c) 2014, Domenic Denicola | [npm](https://www.npmjs.com/package/webidl-conversions) · [home](jsdom/webidl-conversions) |
| `webrtc-adapter` | 9.0.6 | BSD-3-Clause | Copyright (c) 2014, The WebRTC project authors. All rights reserved. | [npm](https://www.npmjs.com/package/webrtc-adapter) · [home](https://github.com/webrtchacks/adapter) |
| `whatwg-url` | 5.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/whatwg-url) · [home](jsdom/whatwg-url) |
| `when-exit` | 2.1.5 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/when-exit) · [home](github:fabiospampinato/when-exit) |
| `which` | 6.0.1 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/which) · [home](https://github.com/npm/node-which) |
| `which-boxed-primitive` | 1.1.1 | MIT | Copyright (c) 2019 Jordan Harband | [npm](https://www.npmjs.com/package/which-boxed-primitive) · [home](https://github.com/inspect-js/which-boxed-primitive#readme) |
| `which-builtin-type` | 1.2.1 | MIT | Copyright (c) 2020 ECMAScript Shims | [npm](https://www.npmjs.com/package/which-builtin-type) · [home](https://github.com/inspect-js/which-builtin-type#readme) |
| `which-collection` | 1.0.2 | MIT | Copyright (c) 2019 Inspect JS | [npm](https://www.npmjs.com/package/which-collection) · [home](https://github.com/inspect-js/which-collection#readme) |
| `which-pm-runs` | 1.1.0 | MIT | Copyright (c) 2017-2022 Zoltan Kochan <z@kochan.io> | [npm](https://www.npmjs.com/package/which-pm-runs) · [home](https://github.com/zkochan/packages/tree/main/which-pm-runs#readme) |
| `which-typed-array` | 1.1.22 | MIT | Copyright (c) 2015 Jordan Harband | [npm](https://www.npmjs.com/package/which-typed-array) · [home](git://github.com/inspect-js/which-typed-array) |
| `widest-line` | 5.0.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/widest-line) · [home](sindresorhus/widest-line) |
| `workerd` | 1.20251118.0 | Apache-2.0 | Copyright (c) the Apache-2.0 authors | [npm](https://www.npmjs.com/package/workerd) · [home](https://github.com/cloudflare/workerd) |
| `world-atlas` | 2.0.2 | ISC | Copyright 2013-2019 Michael Bostock | [npm](https://www.npmjs.com/package/world-atlas) · [home](https://github.com/topojson/world-atlas) |
| `wrangler` | 4.50.0 | MIT OR Apache-2.0 | Copyright (c) the MIT OR Apache-2.0 authors | [npm](https://www.npmjs.com/package/wrangler) · [home](https://github.com/cloudflare/workers-sdk#readme) |
| `wrap-ansi` | 9.0.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/wrap-ansi) · [home](chalk/wrap-ansi) |
| `wrappy` | 1.0.2 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/wrappy) · [home](https://github.com/npm/wrappy) |
| `write-file-atomic` | 7.0.1 | ISC | Copyright (c) 2015, Rebecca Turner | [npm](https://www.npmjs.com/package/write-file-atomic) · [home](https://github.com/npm/write-file-atomic) |
| `ws` | 8.21.3 | MIT | Copyright (c) 2011 Einar Otto Stangvik <einaros@gmail.com> | [npm](https://www.npmjs.com/package/ws) · [home](https://github.com/websockets/ws) |
| `xdg-basedir` | 5.1.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/xdg-basedir) · [home](sindresorhus/xdg-basedir) |
| `xmlhttprequest-ssl` | 2.1.2 | MIT | Copyright (c) 2010 passive.ly LLC | [npm](https://www.npmjs.com/package/xmlhttprequest-ssl) · [home](git://github.com/mjwwit/node-XMLHttpRequest) |
| `xxhash-wasm` | 1.1.0 | MIT | Copyright © 2017 Michael Jungo | [npm](https://www.npmjs.com/package/xxhash-wasm) · [home](https://github.com/jungomi/xxhash-wasm) |
| `y18n` | 5.0.8 | ISC | Copyright (c) 2015, Contributors | [npm](https://www.npmjs.com/package/y18n) · [home](https://github.com/yargs/y18n) |
| `yallist` | 4.0.0 | ISC | Copyright (c) Isaac Z. Schlueter and Contributors | [npm](https://www.npmjs.com/package/yallist) · [home](https://github.com/isaacs/yallist) |
| `yaml` | 2.9.0 | ISC | Copyright Eemeli Aro <eemeli@gmail.com> | [npm](https://www.npmjs.com/package/yaml) · [home](https://eemeli.org/yaml/) |
| `yargs` | 18.0.0 | MIT | Copyright 2010 James Halliday (mail@substack.net); Modified work Copyright 2014 Contributors (ben@npmjs.com) | [npm](https://www.npmjs.com/package/yargs) · [home](https://yargs.js.org/) |
| `yargs-parser` | 21.1.1 | ISC | Copyright (c) the ISC authors | [npm](https://www.npmjs.com/package/yargs-parser) · [home](https://github.com/yargs/yargs-parser) |
| `yocto-queue` | 1.2.2 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/yocto-queue) · [home](sindresorhus/yocto-queue) |
| `yocto-spinner` | 0.2.3 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/yocto-spinner) · [home](sindresorhus/yocto-spinner) |
| `yoctocolors` | 2.2.0 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/yoctocolors) · [home](sindresorhus/yoctocolors) |
| `youch` | 4.1.0-beta.10 | MIT | Copyright (c) 2023 | [npm](https://www.npmjs.com/package/youch) · [home](https://github.com/poppinss/youch#readme) |
| `youch-core` | 0.3.3 | MIT | Copyright (c) 2024 | [npm](https://www.npmjs.com/package/youch-core) · [home](https://github.com/poppinss/youch-core#readme) |
| `zod` | 4.1.8 | MIT | Copyright (c) 2025 Colin McDonnell | [npm](https://www.npmjs.com/package/zod) · [home](https://zod.dev) |
| `zod-to-json-schema` | 3.25.2 | ISC | Copyright (c) 2020, Stefan Terdell | [npm](https://www.npmjs.com/package/zod-to-json-schema) · [home](https://github.com/StefanTerdell/zod-to-json-schema) |
| `zod-to-ts` | unresolved | unknown | Copyright (c) the package authors | [npm](https://www.npmjs.com/package/zod-to-ts) |
| `zwitch` | 2.0.4 | MIT | Copyright (c) the MIT authors | [npm](https://www.npmjs.com/package/zwitch) · [home](wooorm/zwitch) |
