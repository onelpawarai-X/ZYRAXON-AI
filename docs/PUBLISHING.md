# Publishing ZYRAXON

This is the single rulebook for shipping ZYRAXON. It covers the three separate
destinations and the exact workflow to use for each.

| What | Where it goes | Workflow |
| --- | --- | --- |
| npm packages | npmjs.com | `release-npm-vscode.yml` |
| VS Code extension | Open VSX (and VS Code Marketplace when `VSCE_PAT` exists) | `release-npm-vscode.yml` |
| Desktop installers + CLI archives | GitHub Release assets | `release-all.yml` (manual only) |

The three are independent. npm packages never go into a GitHub Release, and the
VSIX is never attached to a GitHub Release. `release-all.yml` owns release
assets; `release-npm-vscode.yml` owns the two package registries.

## The two release systems

**System A — Package release** (`release-npm-vscode.yml`)

- Publishes the 39 npm packages to npmjs.com.
- Publishes the 8-target VSIX to Open VSX (and Marketplace when `VSCE_PAT` is set).
- Creates the GitHub Release page with generated notes and **no files**.
- Safe to run on its own; it never builds desktop or CLI binaries.

**System B — Asset release** (`release-all.yml`)

- Manual only: Actions → Release (All platforms) → Run workflow → `tag=v20.7.0`.
- Resets the assets on that release, then builds and uploads fresh ones.
- Desktop installers: Linux x64, Windows x64, Windows arm64, macOS arm64 + x64.
- CLI archives: Linux, macOS, Windows targets.
- Never triggered by `release: published`; never publishes npm or VSIX.

```text
Test (release-npm-vscode-test.yml)
  └─ Package release (release-npm-vscode.yml)
       ├─ npm 39 ──────────────► npmjs.com
       ├─ VSIX 8 ──────────────► Open VSX / Marketplace
       └─ GitHub Release page (notes only)
            └─ Asset release (release-all.yml, manual)
                 ├─ Desktop installers ─► GitHub Release assets
                 └─ CLI archives ───────► GitHub Release assets
```

Recommended order: **Test → Package release → Asset release** (the last one only
when downloadable binaries are wanted). The reset in System B is intentional:
it guarantees the release contains exactly the assets from that one run.

## 1. GitHub Release assets — manual only

`release-all.yml` is deliberately **manual**. Publishing a release must not
start a six-job, multi-platform build on its own. Run it from
**Actions → Release (All platforms) → Run workflow** with:

```text
tag = v20.7.0
```

What it does:

1. `Preflight` validates every workspace manifest and the lockfile.
2. `Reset release assets` removes the assets on that release so a rerun is clean.
3. Six jobs build and attach their own assets:
   - Desktop installer: Linux x64, Windows x64, Windows arm64, macOS (arm64 + x64)
   - CLI archive set: Linux, macOS, Windows targets
4. Each job uploads its own files with `gh release upload`.

Rules:

- Never add a `release: published` trigger back to `release-all.yml`.
- Never build release assets inside `release-npm-vscode.yml`.
- The release page itself is created by `release-npm-vscode.yml` with
  `--generate-notes`; it has no files until `release-all.yml` runs.

## 2. VS Code extension — 8 platform targets

The extension is `zyraxon.zyraxon`. It is built from `sdks/vscode` and published
for eight targets:

`linux-x64`, `linux-arm64`, `alpine-x64`, `alpine-arm64`, `darwin-x64`,
`darwin-arm64`, `win32-x64`, `win32-arm64`.

How it is built and published:

```bash
cd sdks/vscode
./script/build          # builds every target VSIX into sdks/vscode/dist
./script/publish --skip-download
```

`./script/publish` publishes to Open VSX when `OPENVSX_TOKEN` is set, and to the
VS Code Marketplace when `VSCE_PAT` is set. With only `OPENVSX_TOKEN`, Open VSX
is the only destination.

The `Publish VS Code extension` step in `release-npm-vscode.yml` runs exactly
this command with:

```yaml
VSCE_PAT: ${{ secrets.VSCE_PAT }}
OPENVSX_TOKEN: ${{ secrets.OPENVSX_TOKEN }}
```

Verification:

```bash
curl -s -o /dev/null -w "%{http_code}\n" \
  https://open-vsx.org/api/zyraxon/zyraxon/20.7.0   # 200
curl -s https://open-vsx.org/api/zyraxon/zyraxon | jq '.version, .allVersions'
```

The VSIX files stay in `sdks/vscode/dist` and are **not** uploaded to the GitHub
Release. Install from Open VSX, or attach the VSIX to a GitHub Release only if a
user explicitly asks for a downloadable VSIX.

## 3. npm packages — 39 packages

`script/publish.ts` is the entry point. It calls, in order:

| Step | Script | Publishes |
| --- | --- | --- |
| `cli` | `packages/zyraxon/script/publish.ts` | `zyraxon-ai` + 12 `zyraxon-*` platform packages |
| `preview cli` | `packages/cli/script/publish.ts` | `@zyraxon-ai/cli` + 12 `@zyraxon-ai/cli-*` platform packages |
| `sdk` | `packages/sdk/js/script/publish.ts` | `@zyraxon-ai/sdk` |
| `plugin` | `packages/plugin/script/publish.ts` | `@zyraxon-ai/plugin` |
| `ui` | `packages/ui/script/publish.ts` | `@zyraxon-ai/ui` |
| `libraries` | `npm publish` in each package directory | the 10 shared libraries below |

The 13 scoped libraries are:

`@zyraxon-ai/core`, `@zyraxon-ai/client`, `@zyraxon-ai/llm`,
`@zyraxon-ai/protocol`, `@zyraxon-ai/schema`, `@zyraxon-ai/server`,
`@zyraxon-ai/sdk`, `@zyraxon-ai/sdk-next`, `@zyraxon-ai/plugin`,
`@zyraxon-ai/ui`, `@zyraxon-ai/effect-drizzle-sqlite`,
`@zyraxon-ai/effect-sqlite-node`, `@zyraxon-ai/http-recorder`.

The 12 CLI platform packages are:

`@zyraxon-ai/cli-darwin-arm64`, `@zyraxon-ai/cli-darwin-x64`,
`@zyraxon-ai/cli-darwin-x64-baseline`, `@zyraxon-ai/cli-linux-arm64`,
`@zyraxon-ai/cli-linux-arm64-musl`, `@zyraxon-ai/cli-linux-x64`,
`@zyraxon-ai/cli-linux-x64-baseline`, `@zyraxon-ai/cli-linux-x64-baseline-musl`,
`@zyraxon-ai/cli-linux-x64-musl`, `@zyraxon-ai/cli-windows-arm64`,
`@zyraxon-ai/cli-windows-x64`, `@zyraxon-ai/cli-windows-x64-baseline`.

The 12 `zyraxon-*` platform packages are:

`zyraxon-darwin-arm64`, `zyraxon-darwin-x64`,
`zyraxon-darwin-x64-baseline`, `zyraxon-linux-arm64`,
`zyraxon-linux-arm64-musl`, `zyraxon-linux-x64`, `zyraxon-linux-x64-baseline`,
`zyraxon-linux-x64-baseline-musl`, `zyraxon-linux-x64-musl`,
`zyraxon-windows-arm64`, `zyraxon-windows-x64`,
`zyraxon-windows-x64-baseline`.

Count: 13 libraries + `@zyraxon-ai/cli` + 12 CLI platform + 12 `zyraxon-*` +
`zyraxon-ai` = **39 npm packages**.

How a release publishes them:

```bash
# from the repository root, with NODE_AUTH_TOKEN set
bun ./script/publish.ts
```

`prepareReleaseFiles()` rewrites every workspace `package.json` to the release
version, runs `bun install`, and builds the SDK before publishing. The workflow
sets:

```yaml
NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}
NPM_TOKEN: ${{ secrets.NPM_TOKEN }}
```

The token must be a publish-capable token that can bypass 2FA (Classic
Automation, or Granular with **Bypass 2FA** and read/write for `@zyraxon-ai`).
A token that requires an OTP fails with `EOTP`.

Verification:

```bash
for p in core client llm protocol schema server sdk sdk-next plugin ui \
         effect-drizzle-sqlite effect-sqlite-node http-recorder; do
  npm view "@zyraxon-ai/$p" version
done
npm view @zyraxon-ai/cli version
npm view zyraxon-ai version
npm view @zyraxon-ai/cli-linux-x64 version
npm view zyraxon-linux-x64 version
```

All must print the release version.

### Staged publish approval

npm 12 can stage a publish for a later 2FA check. If `npm publish` prints
"Your package is being processed" but `npm view <pkg>@<version>` is still
missing, and a retry returns:

```text
E409 Cannot publish over previously staged version "<version>"
```

then the version is staged, not public. Approve it at
`https://www.npmjs.com/package/<pkg>` (Staged versions) or, when it is visible
to the CLI:

```bash
npm stage list
npm stage view <stage-id>
npm stage approve <stage-id>
```

Do not bump the version just to work around a staged version. Approve it.

## 4. The release order

1. **Test** — `Release packages (test)` (`release-npm-vscode-test.yml`).
   Builds the CLI, every npm tarball and every VSIX; publishes nothing.
2. **Final** — `Release packages` (`release-npm-vscode.yml`) with
   `version=20.7.0`, `cleanup_old=true`.
   Publishes npm and the extension, commits the version, tags `v20.7.0`, and
   creates the GitHub release page with generated notes and **no assets**.
3. **Assets** (only if wanted) — `Release (All platforms)` (`release-all.yml`)
   with `tag=v20.7.0`. Builds and attaches the desktop installers and CLI
   archives.

Steps 1 and 2 are safe to run on their own. Step 3 is manual and never runs
automatically.

## 5. Tokens

| Secret | Used by | Purpose |
| --- | --- | --- |
| `NPM_TOKEN` | `release-npm-vscode.yml` | npm publish; must bypass 2FA |
| `OPENVSX_TOKEN` | `release-npm-vscode.yml` | Open VSX publish |
| `VSCE_PAT` | `release-npm-vscode.yml` | optional VS Code Marketplace publish |
| `GH_PAT` | `release-npm-vscode.yml`, `release-all.yml` | commit/tag, create release, upload assets |
| `ZYRAXON_API_KEY` | desktop/agent | runtime API key |

Never print a token. Never commit one. Rotate a leaked token immediately.

## 6. Do not

- Do not attach npm tarballs or VSIX files to a GitHub Release.
- Do not add `release: published` back to `release-all.yml`.
- Do not run `release-all.yml` automatically from another workflow.
- Do not publish from a dirty working tree or an unmerged branch.
- Do not use a 2FA-required npm token; use an Automation token.
- Do not bump a version to get past a staged version; approve the staged one.

## 7. Quick checks

```bash
# npm
npm view zyraxon-ai version
npm view @zyraxon-ai/sdk version
npm view @zyraxon-ai/core version

# extension
curl -s -o /dev/null -w "%{http_code}\n" \
  https://open-vsx.org/api/zyraxon/zyraxon/20.7.0

# GitHub release
gh release view v20.7.0 --json tagName,isDraft,isPrerelease,assets
```
