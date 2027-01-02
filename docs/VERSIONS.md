# Versions

The one place that says which version is out, which one comes next, and how the
numbers move. The `package.json` files and `release-all.yml` follow this file.

## The scheme

`20.<minor>.<patch>`, three numbers, no build metadata.

- **major 20** — the desktop app line. It changes only for a break that means the
  whole app has to be replaced, not upgraded.
- **minor** — one feature cycle. A cycle that ships no patch releases ends at `.0`,
  and the next cycle starts at `.0` too (`20.8.0` → `20.9.0`).
- **patch** — a follow-up inside the same cycle, `.1` through `.10` (`20.10.1` …
  `20.10.10`). After patch `.10` the next cycle starts at `.1`, not `.0`
  (`20.10.10` → `20.11.1`), because the cycle that just closed needed fixes.

A minor number followed by no patches is a clean cycle; a `.1` opening means the
previous cycle had patches. Nothing else moves the numbers: a build that only
re-runs is not a new version.

## Released

| Version | Released | What it was |
| --- | --- | --- |
| 20.5.0 | 2026-11-20 | The v2 shell, settings rebuild, session core. |
| 20.6.0 | 2026-11-29 | Prompt vault, tools, the preview panel. |
| 20.7.0 | 2026-12-27 | The remote link reaches the agent, one grain everywhere, preview opens itself. |
| 20.8.0 | 2026-12-27 | Preview and Browser keep their own pages, settings text stops overlapping, reset for remote links, this file. |
| 20.9.0 | 2026-12-27 | Installed apps update themselves again, no fixed time limit on commands or slow model streams, the terminal works without the native module. |
| 20.10.0 | 2026-12-28 | Solid title and composer with grain around them, command and output copied separately, rainbow chat border, no scroll bars drawn. |
| 20.10.1 | 2026-12-28 | Terminal fills the row and keeps typed keys, YouTube stream at 60 fps with the best encoder, tooltips above native views, search and MCP connect always answer, themed home box, grain under edit titles. |
| 20.10.3 | 2026-12-29 | Both site hosts answer at once and the faster answer is kept, the live host is primary everywhere, the terminal row is chat and terminal only, preview reload plus `x_preview_reload`, the updater finds its feed and says so, the CLI drops an import the bundler cannot resolve, and the release workflow builds the tag it is told. |
| 20.10.4 | 2026-12-29 | Updates move into the sidebar, the prompt vault is checked from there, all 254 locales carry every key, the own-14 packages typecheck in every consumer, and the repository root no longer ships build output. |
| 20.10.5 | 2026-12-30 | The rule you state once is kept out of the compacted history and restated every turn, the session's whole record — every message, tool call and answer — is rendered on every turn so the agent knows what it already did, a tool call left running no longer poisons its session, and a shell command moves to the background instead of holding the turn. |
| 20.10.6 | 2026-12-31 | The updater reads the official GitHub release before it trusts its own metadata, checks once a day at launch and on a timer, and installs the downloaded build on quit instead of waiting for a dialog nobody sees. Every mode prompt ends with the same rule: check the newest release last, download in the background, never hold the turn for it. |
| 20.10.7 | 2026-12-31 | The background panel lists what the agent is doing beside the chat — subagents, shell commands and jobs in tabs over one row list — with a live output view, a stop button and keyboard control, and a running command now streams its tail into the server's job registry so the panel shows real progress. The release workflow also gained a ship guard: when a platform's assets are missing, it re-runs the jobs that did not ship instead of leaving the release red and incomplete. |
| 20.10.8 | 2026-12-31 | The test suite is green again: the HttpApi exerciser covers the background job routes, the home smoke test asserts the shell the app actually renders, a browser launch that fails on a machine with no display no longer takes the server down with it, and the Windows screen query waits long enough for a cold runner to answer. |
| 20.10.9 | 2027-01-02 | Every copyright notice is stamped 2027, and the annual stamp can push again: workflow files are excluded from it because a GitHub App token may not update them, and a new file's header now follows the clock instead of a constant. The release ship guard no longer tries to re-run its own run — `release-retry.yml` re-runs the failed platform jobs from outside, bounded by `run_attempt`. |
| 20.10.10 | 2027-01-02 | A running command can be sent to the background from the chat itself: every running shell call carries a Background button under its output, the click promotes the job on the server, the turn stops waiting and the command keeps running. The background panel now sits on the composer's edge as one quiet control instead of a floating card in the corner, and a tool call whose arguments do not fit its schema is handed back to the model as a result it can rewrite instead of ending the run. |

## Next, in order

The next tag to cut is the first row that is not released yet. Follow the order;
do not invent numbers.

| Version | Kind | Note |
| --- | --- | --- |
| 20.11.1 | minor | a cycle after a patch run opens at `.1`, not `.0` |
| 20.11.2 | patch | |
| 20.11.3 | patch | |
| 20.11.4 | patch | |
| 20.11.5 | patch | |
| 20.11.6 | patch | |
| 20.11.7 | patch | |
| 20.11.8 | patch | |
| 20.11.9 | patch | |
| 20.11.10 | patch | |
| 20.12.1 | minor | cycle after a patch run |
| 20.12.2 | patch | |
| 20.12.3 | patch | |
| 20.12.4 | patch | |
| 20.12.5 | patch | |
| 20.12.6 | patch | |
| 20.12.7 | patch | |
| 20.12.8 | patch | |
| 20.12.9 | patch | |
| 20.12.10 | patch | |
| 20.13.1 | minor | |
| 20.13.2 | patch | |
| 20.13.3 | patch | |
| 20.13.4 | patch | |
| 20.13.5 | patch | |
| 20.13.6 | patch | |
| 20.13.7 | patch | |
| 20.13.8 | patch | |
| 20.13.9 | patch | |
| 20.13.10 | patch | |
| 20.14.1 | minor | |
| 20.14.2 | patch | |
| 20.14.3 | patch | |
| 20.14.4 | patch | |
| 20.14.5 | patch | |
| 20.14.6 | patch | |
| 20.14.7 | patch | |
| 20.14.8 | patch | |
| 20.14.9 | patch | |
| 20.14.10 | patch | |
| 20.15.1 | minor | |
| 20.16.1 | minor | |
| 20.17.1 | minor | |
| 20.18.1 | minor | |
| 20.19.1 | minor | |
| 20.20.1 | minor | |
| 20.21.0 | minor | a cycle that ships no patch ends at `.0` |
| 21.0.0 | major | only when the app has to be replaced, not upgraded |

## Cutting a release

1. Set every `version` in `packages/**/package.json`, and the `tag` default in
   `.github/workflows/release-all.yml`, to the next row above.
2. Commit: `chore(release): 20.9.0`.
3. Create the GitHub release on that tag, then dispatch **Release (All platforms)**
   with the same tag.
4. Add the row to Released here and drop it from Next.
