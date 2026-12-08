# IDE Integration Tasks

**Design**: `.specs/features/ide-integration/design.md`
**Status**: Implemented (D1–D5); first publishes pending

Five deliverables, one pull request each, strictly sequential: each branch starts from `develop` after the previous PR is rebase-merged (`gitflow start feat <name>`). Per AD-012 this file is removed once the feature ships; the spec traceability then points to test files.

| Deliverable | Branch | Tasks | Requirements |
| --- | --- | --- | --- |
| D1 | `feat/cli-json-output` | T1.1–T1.8 | JSON-01..10, STAT-01..07, HINT-01..02 |
| D2 | `feat/ts-client` | T2.1–T2.7 | CLIENT-01..09, WS-01..05, VERS-01..03 |
| D3 | `feat/vscode-extension` | T3.1–T3.9 | EXT-01..13 |
| D4 | `feat/extension-packaging` | T4.1–T4.4 | PKG-01..06, VERS-04 |
| D5 | `feat/mcp-server` | T5.1–T5.6 | MCP-01..08 |

Gates for the TypeScript packages are added to `.specs/codebase/TESTING.md` by T2.7:

| Gate | Command |
| --- | --- |
| quick (bash) | `bats test/<module>.bats` |
| full (bash) | `make check` |
| bash 3.2 | `GITFLOW_TEST_BASH=/bin/bash make check` (macOS) |
| pkg-quick | `npm test -w packages/<pkg>` |
| pkg-full | `npm run check` (= lint + typecheck + unit tests of every workspace) |
| ext-integration | `xvfb-run -a npm run test:integration -w packages/vscode` (Linux; plain on macOS/Windows) |
| ext-package (added by D4) | `npm run package -w packages/vscode && xvfb-run -a npm run test:package -w packages/vscode` |

Baseline: 298 bats tests. "No silent deletions" = the bats count never drops below the previous task's count.

---

## Execution Plan

### Dependency graph between deliverables

```
D1 feat/cli-json-output ──→ D2 feat/ts-client ──→ D3 feat/vscode-extension ──→ D4 feat/extension-packaging ──→ D5 feat/mcp-server
```

Each arrow = "merged into `develop`" (the next branch needs the previous code). Additionally, D4's first publish and D5's first publish need a CLI release containing D1 (`0.4.0`) on `main`.

### Phase 1: D1 `feat/cli-json-output`

```
T1.1 ──→ T1.2 ──┬→ T1.3 [P] ──┐
                ├→ T1.4 [P] ──┼──→ T1.6 ──→ T1.7 ──→ T1.8
                └→ T1.5 [P] ──┘
```

### Phase 2: D2 `feat/ts-client`

```
T2.1 ──→ T2.2 ──┬→ T2.3 [P] ──┐
                ├→ T2.4 [P] ──┼──→ T2.6 ──→ T2.7
                └→ T2.5 [P] ──┘
```

### Phase 3: D3 `feat/vscode-extension`

```
T3.1 ──→ T3.2 ──┬→ T3.3 [P] ──┐
                ├→ T3.4 [P] ──┤
                ├→ T3.5 [P] ──┼──→ T3.8 ──→ T3.9
                ├→ T3.6 [P] ──┤
                └→ T3.7 [P] ──┘
```

### Phase 4: D4 `feat/extension-packaging`

```
T4.1 ──→ T4.2 ──→ T4.3 ──→ T4.4
```

### Phase 5: D5 `feat/mcp-server`

```
T5.1 ──→ T5.2 ──→ T5.3 ──┬→ T5.4 [P] ──┬──→ T5.6
                         └→ T5.5 [P] ──┘
```

---

## Task Breakdown

### D1 — `feat/cli-json-output`

#### T1.1: JSON encoder and collector

**What**: `lib/json.sh` with `json_str`, `json_bool`, `json_null`, `json_num`, `json_arr`, `json_obj`, `json_enabled`, `json_begin`, `json_result_set`, `json_finish`.
**Where**: `lib/json.sh` (new), `test/json.bats` (new), `Makefile` (SHELL_FILES picks it up through the wildcard — confirm)
**Depends on**: None
**Reuses**: `lib/core.sh` conventions; scenario helpers for `json_begin` tests
**Requirement**: JSON-03, JSON-05, JSON-10

**Done when**:

- [x] `json_str` round-trips `"`, `\`, `\n`, `\t`, `\r`, U+0001, U+001F, `é`, `日本` (checked by `python3 -c 'import json,sys; print(json.load(sys.stdin))'`)
- [x] `json_finish` emits the envelope with keys in the documented order; last `json_result_set` wins per key
- [x] Works under bash 3.2 (`GITFLOW_TEST_BASH=/bin/bash`) with `set -euo pipefail`
- [x] Gate check passes: `bats test/json.bats` and `make lint`
- [x] Test count: ≥ 298 + new `json.bats` tests

**Tests**: unit
**Gate**: quick

**Verify**: `bats test/json.bats` → all ok; `shellcheck lib/json.sh` → no output.

**Commit**: `feat(json): add a pure-bash JSON encoder and result collector`

---

#### T1.2: `--json` flag, stdout isolation and error/warning capture

**What**: `bin/gitflow` strips `--json`, calls `json_begin`; `die`/`usage_error`/`warn` record into the collector; help and `--version` ignore JSON mode.
**Where**: `bin/gitflow`, `lib/core.sh`, `test/cli.bats`
**Depends on**: T1.1
**Reuses**: `wants_help` pre-scan pattern
**Requirement**: JSON-01, JSON-02, JSON-04, JSON-09

**Done when**:

- [x] `gitflow finish --json` on `develop` → stdout is one JSON object with `ok:false`, `exitCode:1`, `error.message` equal to the human message; stderr keeps `gitflow: error: …`; exit 1
- [x] `gitflow start --json` (missing type) → `exitCode:2`, exit 2
- [x] A `die` raised inside `$(...)` (e.g. `tag` with an invalid version file) still produces `error.message`
- [x] `gitflow start --help --json` prints human help; `gitflow --version` unchanged
- [x] Every existing test passes unchanged (JSON-02)
- [x] Gate check passes: `make check`
- [x] Test count: ≥ previous + new `cli.bats` cases

**Tests**: integration
**Gate**: full

**Verify**: `bats test/cli.bats test/help.bats`; manual: `bin/gitflow finish --json 2>/dev/null | python3 -m json.tool`.

**Commit**: `feat(cli): add the --json flag with a single JSON document on stdout`

---

#### T1.3: JSON results for `start` [P]

**What**: `json_result_set` calls in `start_work_branch` and `start_versioned_branch` (including partial result on push failure).
**Where**: `lib/commands/start.sh`, `test/start-work.bats`, `test/start-release.bats`, `test/start-hotfix.bats`
**Depends on**: T1.2
**Reuses**: existing scenarios in the three start suites
**Requirement**: JSON-04, JSON-06

**Done when**:

- [x] `start feat x --json` → `{branch:"feat/x", type:"feat", base:"origin/develop", pushed:false}`
- [x] `start release --json` → includes `version`, `commit` (40-hex), `pushed:true`
- [x] Failed push (REL-06 scenario) → `ok:false` with `result.branch` and `result.pushed:false`
- [x] Gate check passes: `bats test/start-work.bats test/start-release.bats test/start-hotfix.bats`
- [x] Test count: ≥ previous + ≥ 4 new tests

**Tests**: integration
**Gate**: quick

**Commit**: `feat(start): report the created branch as JSON`

---

#### T1.4: JSON results for `finish`, `sync` and pull requests [P]

**What**: `pr_open`/`pr_print_fallback` record `pullRequest`/`compareUrl`; `finish_publish` and `cmd_sync` record `base`, `head`, `pushed`/`upToDate`, `mergeMethod`; `gh` called with `NO_COLOR=1` in JSON mode.
**Where**: `lib/pr.sh`, `lib/commands/finish.sh`, `lib/commands/sync.sh`, `test/pr.bats`, `test/finish.bats`, `test/sync.bats`
**Depends on**: T1.2
**Reuses**: `test/helpers/gh-stub` (created/existing/unauthenticated variants)
**Requirement**: JSON-07

**Done when**:

- [x] `pullRequest.state` is `created` or `existing` per stub; `null` + `compareUrl` when gh is missing; both `null` for non-GitHub remotes
- [x] `sync --json` with nothing to sync → `upToDate:true`, `pullRequest:null`
- [x] Gate check passes: `bats test/pr.bats test/finish.bats test/sync.bats`
- [x] Test count: ≥ previous + ≥ 5 new tests

**Tests**: integration
**Gate**: quick

**Commit**: `feat(finish,sync): report pull requests and compare URLs as JSON`

---

#### T1.5: JSON results for `tag` [P]

**What**: `cmd_tag` records `tag`, `version`, `commit`, `created`, `pushed` in both the create and the no-op branches.
**Where**: `lib/commands/tag.sh`, `test/tag.bats`
**Depends on**: T1.2
**Requirement**: JSON-08

**Done when**:

- [x] First run `created:true, pushed:true`; second run `created:false`; tag on another commit → `ok:false`
- [x] Gate check passes: `bats test/tag.bats`
- [x] Test count: ≥ previous + ≥ 3 new tests

**Tests**: integration
**Gate**: quick

**Commit**: `feat(tag): report the tag as JSON`

---

#### T1.6: `gitflow status` (core fields)

**What**: Extract `git_operation_in_progress` from `git_assert_repo`; new `lib/commands/status.sh` (`cmd_status [--fetch]`, `status_try`, human and JSON output); `help_status` and `status` in `help_overall`.
**Where**: `lib/git.sh`, `lib/commands/status.sh` (new), `lib/commands/help.sh`, `test/status.bats` (new), `test/help.bats`, `test/git.bats`
**Depends on**: T1.3, T1.4, T1.5
**Reuses**: `config_load`, `adapter_detect`, `adapter_get`, `resolve_next`, `git_remote_branches`, `git_remote_web_url`, `pr_gh_ready` logic (without the warning)
**Requirement**: STAT-01..07

**Done when**:

- [x] Scenario `1.4.2` + remote `hotfix/1.4.3`: `next.release=1.5.0`, `next.majorRelease=2.0.0`, `next.hotfix=1.4.4`, `openHotfixes=["hotfix/1.4.3"]`
- [x] Values equal what `start release`, `start release --major`, `start hotfix` create in the same scenario (STAT-07)
- [x] Detached HEAD, mid-rebase, no version file, two version files, missing remote `develop` → exit 0, `null` fields, warnings
- [x] Outside a repo → exit 1; status never changes `git for-each-ref` output or the work tree (snapshot before/after)
- [x] `--fetch` fetches; without it, no fetch (remote bare repo updated behind the clone is not seen)
- [x] `git_assert_repo` behavior unchanged (`git.bats` green)
- [x] Gate check passes: `make check`
- [x] Test count: ≥ previous + ≥ 10 new tests

**Tests**: integration
**Gate**: full

**Commit**: `feat(status): add the status command`

---

#### T1.7: Action availability hints

**What**: `result.actions` with `{available, reason}` for six actions, computed through `status_try` around existing predicates.
**Where**: `lib/commands/status.sh`, `test/status.bats`
**Depends on**: T1.6
**Reuses**: `finish_branch_version`, `start_assert_no_open_release`, `sync_target`, `git status --porcelain`
**Requirement**: HINT-01, HINT-02

**Done when**:

- [x] Dirty `develop`: `startRelease.available=false`, reason mentions uncommitted changes
- [x] On `release/1.5.0`: `finish.available=true`; on `main`: `tag.available=true`, `finish.available=false`
- [x] Gate check passes: `bats test/status.bats`
- [x] Test count: ≥ previous + ≥ 4 new tests

**Tests**: integration
**Gate**: quick

**Commit**: `feat(status): report which actions are available`

---

#### T1.8: JSON end-to-end, docs and traceability

**What**: JSON variant of the full cycle in `e2e.bats`; README (`gitflow status`, `--json` section with the envelope and schema rule); `docs/design.md` (JSON contract); spec traceability rows JSON/STAT/HINT → Verified.
**Where**: `test/e2e.bats`, `README.md`, `docs/design.md`, `.specs/features/ide-integration/spec.md`
**Depends on**: T1.7
**Requirement**: JSON-01..10, STAT-01..07 (end-to-end confirmation)

**Done when**:

- [x] e2e: start feat → start release → finish → tag → sync, each with `--json`, every stdout parses
- [x] README documents `status`, `--fetch`, `--json`, envelope, `schemaVersion` rule
- [ ] Gate check passes: `make check`; macOS job green (`GITFLOW_TEST_BASH=/bin/bash make check`)
- [x] Test count: ≥ previous + ≥ 1

**Tests**: e2e
**Gate**: full

**Verify (deliverable D1)**:

```sh
make check
GITFLOW_TEST_BASH=/bin/bash make check            # macOS
bin/gitflow status                                 # human summary
bin/gitflow status --json | python3 -m json.tool   # valid JSON, adapter "text"
```

**Commit**: `docs: document gitflow status and the JSON output`

---

### D2 — `feat/ts-client`

#### T2.1: Workspace scaffolding and release isolation

**What**: Root `package.json` (`private`, npm workspaces `packages/*`, scripts `check`, `lint`, `typecheck`, `test`), `package-lock.json`, `.gitignore`, `.gitflow-toolkit` (`version_adapter=text`), `tsconfig.base.json`, `eslint.config.mjs`; `test/self.bats`; package-tag regression tests.
**Where**: repository root, `test/self.bats` (new), `test/resolve.bats`, `test/install.bats`
**Depends on**: T1.8 (D1 merged)
**Reuses**: `adapter_detect`, `status --json`
**Requirement**: WS-01, WS-02, WS-03, WS-05, VERS-01

**Done when**:

- [x] `test/self.bats`: `bin/gitflow status --json` at `$GITFLOW_ROOT` → `version.adapter="text"`, `version.current` = `cat VERSION` (works on a detached CI checkout)
- [x] `resolve.bats`: tags `vscode-v9.9.9` and `mcp-v9.9.9` do not change `resolve_current`
- [x] `install.bats`: a fixture tag list with `vscode-v9.9.9` still selects the highest `vX.Y.Z`; `make install` tree unchanged
- [x] `npm ci` leaves `git status --porcelain` empty
- [x] Gate check passes: `make check`
- [x] Test count: ≥ previous + ≥ 3

**Tests**: integration
**Gate**: full

**Commit**: `build: add npm workspaces and pin the toolkit's version adapter to text`

---

#### T2.2: Client types and errors

**What**: `packages/client` package skeleton, `types.ts` (envelope + results + `StartRequest`), `errors.ts` (error hierarchy), `index.ts` exports, `gitflowToolkit.minCliVersion: "0.4.0"`.
**Where**: `packages/client/{package.json,tsconfig.json,vitest.config.ts,src/types.ts,src/errors.ts,src/index.ts}`, `packages/client/test/errors.test.ts`
**Depends on**: T2.1
**Requirement**: CLIENT-04 (types), CLIENT-09

**Done when**:

- [x] Types match design Data Models; `WORK_BRANCH_NAME_PATTERN` exported
- [x] Error classes keep `name`, `exitCode`, `stderr`, partial `result`; `instanceof` and `name` survive bundling: each class sets a literal `name` and fixes its prototype (tested on the sources; the bundled build is exercised by the extension in D3)
- [x] Gate check passes: `npm test -w packages/client` and `npm run typecheck`

**Tests**: unit
**Gate**: pkg-quick

**Commit**: `feat(client): add result types and error classes`

---

#### T2.3: CLI and bash location [P]

**What**: `locate.ts` (cliPath → bundledCliPath → PATH) and `bash.ts` (POSIX bash; Windows: option → Git for Windows from `git.exe` → standard paths; WSL launcher rejected), with injectable `fs`/`env`/`platform`.
**Where**: `packages/client/src/locate.ts`, `packages/client/src/bash.ts`, `packages/client/test/locate.test.ts`, `packages/client/test/bash.test.ts`
**Depends on**: T2.2
**Requirement**: CLIENT-01, CLIENT-03

**Done when**:

- [x] Resolution order and `CliNotFoundError` (listing tried locations) covered
- [x] Windows cases simulated: `C:\Program Files\Git\cmd\git.exe` → `…\Git\bin\bash.exe`; `C:\Windows\System32\bash.exe` rejected; `BashNotFoundError`
- [x] Gate check passes: `npm test -w packages/client`

**Tests**: unit
**Gate**: pkg-quick

**Commit**: `feat(client): locate the gitflow CLI and bash`

---

#### T2.4: Process execution and envelope parsing [P]

**What**: `exec.ts` — `execFile` without shell, `--json` appended, `GIT_TERMINAL_PROMPT=0`, timeout/abort, parse + validate envelope, map to typed errors.
**Where**: `packages/client/src/exec.ts`, `packages/client/test/fixtures/fake-gitflow`, `packages/client/test/exec.test.ts`
**Depends on**: T2.2
**Requirement**: CLIENT-02, CLIENT-04, CLIENT-05, CLIENT-07, CLIENT-08

**Done when**:

- [x] Fake CLI records argv/env/cwd: arguments arrive verbatim (spaces, `;`, `$()` not interpreted); cwd with spaces works
- [x] `ok:false` exit 1 → `GitflowCommandError` with partial result; exit 2 → `GitflowUsageError`
- [x] Malformed/empty stdout, unknown `schemaVersion`, signal exit → `CliProtocolError`
- [x] Timeout → `CliTimeoutError`; abort → `CliAbortedError`; child killed
- [x] Gate check passes: `npm test -w packages/client`

**Tests**: unit
**Gate**: pkg-quick

**Commit**: `feat(client): run the CLI and parse its JSON output`

---

#### T2.5: Minimum CLI version check [P]

**What**: `version.ts` — `bash <cli> --version`, semver compare, memoized per CLI path, overridable `minCliVersion`.
**Where**: `packages/client/src/version.ts`, `packages/client/test/version.test.ts`
**Depends on**: T2.2
**Requirement**: CLIENT-06, VERS-03

**Done when**:

- [x] `0.3.0` vs min `0.4.0` → `CliVersionError` naming both; `0.10.0` > `0.9.0`; garbage → `CliVersionError`
- [x] `--version` called once per path across many commands
- [x] Gate check passes: `npm test -w packages/client`

**Tests**: unit
**Gate**: pkg-quick

**Commit**: `feat(client): enforce the minimum CLI version`

---

#### T2.6: `GitflowClient` facade and real-CLI smoke test

**What**: `client.ts` composing locate/bash/version/exec; methods `status/start/finish/sync/tag`; smoke test against `bin/gitflow` in a temporary repo (bare remote + clone, as in `common.bash`).
**Where**: `packages/client/src/client.ts`, `packages/client/test/client.test.ts`, `packages/client/test/smoke.test.ts`
**Depends on**: T2.3, T2.4, T2.5
**Requirement**: CLIENT-01..09 (integration)

**Done when**:

- [x] `StartRequest` maps to argv (`release` + `bump:'major'` → `start release --major`; `version` → `--version X.Y.Z`; both → client-side `TypeError` before spawning)
- [x] Smoke: `status` then `start({type:'feat', name:'x'})` on a temp repo with `minCliVersion` override (develop still reports the previous version)
- [x] Gate check passes: `npm run check`

**Tests**: unit + integration (smoke)
**Gate**: pkg-full

**Commit**: `feat(client): add the GitflowClient facade`

---

#### T2.7: CI job and testing docs

**What**: `packages` job in `ci.yml` (setup-node LTS, `npm ci`, `npm run check`; matrix `ubuntu-latest` + `windows-latest`, Windows informative); `.specs/codebase/TESTING.md` rows for `packages/*`; README "Contributing" mentions `npm ci && npm run check`.
**Where**: `.github/workflows/ci.yml`, `.specs/codebase/TESTING.md`, `README.md`, `.specs/features/ide-integration/spec.md` (traceability)
**Depends on**: T2.6
**Requirement**: WS-04, VERS-02 (documented in README "Releases" section)

**Done when**:

- [x] `check (ubuntu-latest)` and `check (macos-latest)` unchanged
- [ ] `packages (ubuntu-latest)` green in CI; Windows client tests run (smoke against real CLI via Git Bash — result recorded, to verify): pending the first CI run of the pull request
  - First `windows-latest` run: 7 client failures — children left running after a timeout/abort, `'quoted'` received as `quoted`, SIGKILL reported as exit code 2304, `repoRoot` as `C:/Users/runneradmin/...` vs `C:\Users\RUNNER~1\...`, a `bash$` expectation, and a smoke test depending on the previous one. Fixed in `bugfix/windows-client` (design: "Windows (Git for Windows bash)"); the extension and MCP suites had not run on Windows yet (npm stops at the first failing workspace), so the job stays `continue-on-error` until a run of the fix passes
  - Second run (PR #44): every client test failed with exit 127, as `execFile` dropped `argv0` (and, on POSIX, `detached`, so only bash was killed on timeout); MCP `bin.test.ts` failed on a CRLF `LICENSE`. Fixed by spawning the CLI directly, kill tests whose marker is written by a child process, and `LICENSE text eol=lf`
  - Third run (PR #44, `20811b2`): one failure, the fake CLI's `$PWD` was the MSYS mount `/tmp/...` (where `%TEMP%` lives) and the client turned it into `\tmp\...`; the real CLI had the same issue for `gitCommonDir` (`pwd -P`). Fixed with `git_physical_dir` (`pwd -W`) in the CLI and fakes, and a client that maps only `/c/...`
- [x] TESTING.md lists unit (vitest), ext-integration and the new gates
- [x] Gate check passes: `make check` and `npm run check`

**Tests**: none (CI config, docs)
**Gate**: full + pkg-full

**Verify (deliverable D2)**:

```sh
make check
npm ci && npm run check
bin/gitflow status --json | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["result"]["version"]["adapter"]=="text"'
git status --porcelain   # empty after npm ci
```

**Commit**: `ci: run the TypeScript package checks`

---

### D3 — `feat/vscode-extension`

#### T3.1: Extension scaffold

**What**: `packages/vscode` manifest (`contributes.viewsContainers.activitybar`, `views` Status/Actions, `commands` with category "Gitflow", `menus`, `configuration` with four settings, `activationEvents: ["onStartupFinished"]`, `engines.vscode` minimum to verify), esbuild config, `extension.ts` wiring stub, vitest + `@vscode/test-electron` harness, output channel.
**Where**: `packages/vscode/{package.json,esbuild.mjs,tsconfig.json,src/extension.ts,test/unit/,test/integration/}`
**Depends on**: T2.7 (D2 merged)
**Requirement**: EXT-02 (registration), EXT-07 (channel), EXT-13

**Done when**:

- [x] `npm run build -w packages/vscode` produces `dist/extension.js`
- [x] Integration test: extension activates; all nine commands registered
- [x] Gate check passes: `npm test -w packages/vscode` and ext-integration

**Tests**: unit + integration
**Gate**: pkg-quick + ext-integration

**Commit**: `feat(vscode): scaffold the extension`

---

#### T3.2: Ports, repository registry and status store

**What**: `ports.ts`, `repositories.ts` (folders → distinct `repoRoot`), `statusStore.ts` (cached status, debounced/coalesced refresh, change event), `lock.ts`.
**Where**: `packages/vscode/src/{ports,repositories,statusStore,lock}.ts`, `packages/vscode/test/unit/{repositories,statusStore,lock}.test.ts`
**Depends on**: T3.1
**Requirement**: EXT-09 (store), EXT-10, EXT-11 (lock)

**Done when**:

- [x] Two folders in the same repo → one entry; folder outside any repo ignored; folder add/remove handled
- [x] Five refreshes within 300 ms → one CLI call
- [x] Lock rejects a second mutating call for the same repo, allows another repo
- [x] Gate check passes: `npm test -w packages/vscode`

**Tests**: unit
**Gate**: pkg-quick

**Commit**: `feat(vscode): track repositories and their gitflow status`

---

#### T3.3: Status and Actions tree views [P]

**What**: `views/statusTree.ts`, `views/actionsTree.ts` (multi-root roots, hint tooltips, item commands).
**Where**: `packages/vscode/src/views/*.ts`, `packages/vscode/test/unit/views.test.ts`
**Depends on**: T3.2
**Requirement**: EXT-01, EXT-10

**Done when**:

- [x] Snapshot of tree items for: feat branch, release branch, detached HEAD, null version, multi-repo
- [x] Unavailable action shows `reason` as tooltip and still runs on click (CLI decides)
- [x] Gate check passes: `npm test -w packages/vscode`

**Tests**: unit
**Gate**: pkg-quick

**Commit**: `feat(vscode): add the status and actions views`

---

#### T3.4: Start commands with prompts and confirmation [P]

**What**: `commands/start.ts` — work (type QuickPick + validated InputBox), release (minor/major/explicit QuickPick), hotfix; modal confirmation for release/hotfix; progress; result notification.
**Where**: `packages/vscode/src/commands/start.ts`, `packages/vscode/test/unit/start.test.ts`
**Depends on**: T3.2
**Requirement**: EXT-03, EXT-04, EXT-05, EXT-06, EXT-11

**Done when**:

- [x] InputBox validator rejects `Feat`, `-x`, `a b`; accepts `123-login.form`
- [x] Release QuickPick shows values from `status.next`; explicit version validated `X.Y.Z`
- [x] Cancel at any prompt or confirmation → client never called
- [x] Gate check passes: `npm test -w packages/vscode`

**Tests**: unit
**Gate**: pkg-quick

**Commit**: `feat(vscode): add the start commands`

---

#### T3.5: Finish, sync, tag and open pull request [P]

**What**: `commands/{finish,sync,tag,openPullRequest}.ts`; confirmation, progress, notification with "Open Pull Request" (`env.openExternal`) and "Show Output"; output channel logging (argv, duration, exit code, stderr; no env).
**Where**: `packages/vscode/src/commands/*.ts`, `packages/vscode/src/output.ts`, `packages/vscode/test/unit/{finish,sync,tag,output}.test.ts`
**Depends on**: T3.2
**Requirement**: EXT-05, EXT-06, EXT-07, EXT-11

**Done when**:

- [x] `pullRequest.url` preferred over `compareUrl`; neither → no button
- [x] Failure shows the CLI message; partial `pushed:true` mentioned
- [x] Output channel log contains no `GH_TOKEN`/`GITHUB_TOKEN` even when set in env (test)
- [x] Gate check passes: `npm test -w packages/vscode`

**Tests**: unit
**Gate**: pkg-quick

**Commit**: `feat(vscode): add the finish, sync and tag commands`

---

#### T3.6: Status bar item [P]

**What**: `statusBar.ts` — active editor's repository, text `$(git-branch) <branchType> · <version>`, click → actions QuickPick.
**Where**: `packages/vscode/src/statusBar.ts`, `packages/vscode/test/unit/statusBar.test.ts`
**Depends on**: T3.2
**Requirement**: EXT-08

**Done when**:

- [x] Hidden with zero repos; follows active editor across two repos; null version renders `-`
- [x] Gate check passes: `npm test -w packages/vscode`

**Tests**: unit
**Gate**: pkg-quick

**Commit**: `feat(vscode): show the gitflow state in the status bar`

---

#### T3.7: Refresh on git state change [P]

**What**: `gitWatcher.ts` — built-in Git API events, fallback `FileSystemWatcher` on `gitDir`/`gitCommonDir`; triggers `StatusStore.refresh`.
**Where**: `packages/vscode/src/gitWatcher.ts`, `packages/vscode/test/unit/gitWatcher.test.ts`
**Depends on**: T3.2
**Requirement**: EXT-09

**Done when**:

- [x] With a fake Git API: state change → one refresh after debounce
- [x] Without the Git API: watcher patterns built from `gitDir`/`gitCommonDir` (linked worktree case)
- [x] Disposables released on deactivate
- [x] Gate check passes: `npm test -w packages/vscode`

**Tests**: unit
**Gate**: pkg-quick

**Commit**: `feat(vscode): refresh when the git state changes`

---

#### T3.8: Setup errors and settings wiring

**What**: One-time actionable notifications for `CliNotFoundError`, `BashNotFoundError`, `CliVersionError`; settings read and re-read on change (`cliPath`, `bashPath`, `statusFetch`, `timeoutSeconds`); full `activate` wiring.
**Where**: `packages/vscode/src/extension.ts`, `packages/vscode/src/setupErrors.ts`, `packages/vscode/test/unit/setupErrors.test.ts`
**Depends on**: T3.3, T3.4, T3.5, T3.6, T3.7
**Requirement**: EXT-12, EXT-13

**Done when**:

- [x] Ten failing commands with a missing CLI → one notification
- [x] Changing `gitflow.cliPath` recreates the client and refreshes
- [x] Gate check passes: `npm run check`

**Tests**: unit
**Gate**: pkg-full

**Commit**: `feat(vscode): report setup problems once with a fix`

---

#### T3.9: Integration smoke suite and CI

**What**: `@vscode/test-electron` tests with a fake CLI via `gitflow.cliPath`: activation, `gitflow.start.work` with stubbed prompts, tree contents, multi-root workspace fixture; CI step under `xvfb-run`.
**Where**: `packages/vscode/test/integration/*.test.ts`, `packages/vscode/test/fixtures/`, `.github/workflows/ci.yml`, spec traceability
**Depends on**: T3.8
**Requirement**: EXT-01..13 (host-level confirmation)

**Done when**:

- [x] Fake CLI receives `start feat my-branch --json` with `cwd` = repo root
- [x] Multi-root fixture shows two repository nodes
- [x] Gate check passes: ext-integration in CI (Linux), `npm run check`

**Tests**: integration
**Gate**: ext-integration

**Verify (deliverable D3)**:

```sh
npm ci && npm run check
xvfb-run -a npm run test:integration -w packages/vscode
# Manual: F5 "Run Extension" in VS Code and in Cursor (dev host), with gitflow on PATH
```

**Commit**: `test(vscode): add the extension host smoke suite`

**Notes (as built)**:

- The smoke suite runs headless under `xvfb-run` against VS Code stable and 1.85.0 (the `engines.vscode` minimum); a small in-host runner (`test/integration/harness.ts`) replaces mocha, whose `glob`/`minimatch` dependencies had open advisories.
- Prompts and notifications are replaced through the object `activate` returns (`overridePorts`, test support only): a test cannot stub `vscode.window` for another extension.
- Each extension source module has its unit test; `settings`, `output` and `messages` (result → message mapping) were added to the planned list. `commands/navigation.ts` holds `openPullRequest` and `showActions`.

---

### D4 — `feat/extension-packaging`

#### T4.1: Bundle the CLI into the package

**What**: `scripts/copy-cli.mjs` (copies `bin lib adapters VERSION LICENSE`), `files` allowlist, `package` script (`vsce package --no-dependencies`), `.vsix` check (`scripts/check-vsix.mjs`, run by `npm run package`) and packaging unit tests.
**Where**: `packages/vscode/scripts/{copy-cli,check-vsix}.mjs`, `packages/vscode/package.json`, `packages/vscode/LICENSE`, `packages/vscode/test/unit/packaging.test.ts`
**Depends on**: T3.9 (D3 merged)
**Requirement**: PKG-01, PKG-06

**Done when**:

- [x] `.vsix` contains `extension/cli/bin/gitflow`, `extension/cli/lib/**`, `extension/cli/adapters/**`, `extension/cli/VERSION`, `extension/dist/extension.js`; no `node_modules`, `src`, `test`, `*.ts`
- [x] Bundled shell files have LF endings regardless of checkout (`.gitattributes` or copy-time check)
- [x] Gate check passes: `npm run package -w packages/vscode` and `npm test -w packages/vscode`

**Tests**: unit
**Gate**: pkg-quick

**Commit**: `feat(vscode): bundle the gitflow CLI in the extension package`

---

#### T4.2: Use the bundled CLI

**What**: `bundledCli.ts` — path resolution, `chmod 0755` on POSIX when needed, passed as `bundledCliPath`; status tree shows CLI source (`bundled`/`path`/`setting`) and version.
**Where**: `packages/vscode/src/bundledCli.ts`, `packages/vscode/src/extension.ts`, `packages/vscode/test/unit/bundledCli.test.ts`, integration test installing the built `.vsix`
**Depends on**: T4.1
**Requirement**: PKG-01, PKG-02

**Done when**:

- [x] Mode 0644 files become 0755 on activation (unit, temp dir)
- [x] Integration: installed `.vsix` with an empty `PATH` for `gitflow` runs `status` via the bundled CLI
- [x] Gate check passes: `npm run check` + ext-integration

**Tests**: unit + integration
**Gate**: pkg-full + ext-integration

**Commit**: `feat(vscode): run the bundled CLI and fall back to PATH`

---

#### T4.3: Extension documentation

**What**: `packages/vscode/README.md` (features, screenshots placeholder, settings, Windows/Git Bash note, Cursor install via Open VSX), `CHANGELOG.md`, `LICENSE`, `media/icon.png`; root README "Editor integration" section.
**Where**: `packages/vscode/`, `README.md`
**Depends on**: T4.2
**Requirement**: PKG-05

**Done when**:

- [x] `vsce package` emits no README/LICENSE/repository warnings
- [x] Root README links to the extension README

**Tests**: none (docs)
**Gate**: build (`npm run package -w packages/vscode`)

**Commit**: `docs(vscode): document the extension`

---

#### T4.4: Publish workflow

**What**: `.github/workflows/publish-vscode.yml` (verify tag/version/main/minCliVersion → package → publish to Marketplace and Open VSX → GitHub release with the `.vsix`), protected Environment `marketplaces`; README "Releases" documents the tag procedure and the `VSCE_PAT`/`OVSX_PAT` secrets.
**Where**: `.github/workflows/publish-vscode.yml`, `README.md`, spec traceability
**Depends on**: T4.3
**Requirement**: PKG-03, PKG-04, VERS-02, VERS-04

**Done when**:

- [ ] `workflow_dispatch` dry-run input (`publish: false`) builds and uploads the artifact without publishing — to run once the workflow is on the default branch (GitHub only offers "Run workflow" for workflows there); the same steps run in CI (`Package the extension`)
- [x] Tag/version mismatch, commit not on `main`, `VERSION < minCliVersion` each fail `verify` — tested with bats (`test/publish-vscode.bats`) against `scripts/verify-release.sh`, the script the workflow runs, in temporary repositories; neither `act` nor a fork was used
- [x] Missing secret → step fails naming it
- [x] Actions pinned by SHA like existing workflows

**Tests**: none (CI config; the dry-run is the check)
**Gate**: dry-run workflow green

**Verify (deliverable D4)**:

```sh
npm ci && npm run package -w packages/vscode
unzip -l packages/vscode/*.vsix | grep -E 'extension/cli/(bin/gitflow|VERSION)'
code --install-extension packages/vscode/*.vsix   # then run "Gitflow: Refresh"
```

**Commit**: `ci: publish the VS Code extension on vscode-v tags`

**Notes (as built)**:

- `npm run package -w packages/vscode` = `vscode:prepublish` (build the client and the extension, `copy-cli.mjs`) + `vsce package --no-dependencies` + `check-vsix.mjs`. The `.vsix` (about 56 KB, 30 files) holds `dist/extension.js`, `cli/{bin,lib,adapters,VERSION,LICENSE}`, `media/`, `readme.md`, `changelog.md`, `LICENSE.txt` and `package.json`. CI's `packages` job packages it and runs the installed-package host test (`npm run test:package`) on every pull request.
- The installed-package host test (`test/integration/runPackaged.ts`) installs the `.vsix` with the downloaded VS Code's `--install-extension`, removes the executable bits, removes every `PATH` directory holding a `gitflow`, and loads the installed directory as the extension under test. While `develop` still reports the previous CLI (0.3.0 < `minCliVersion` 0.4.0, AD-015) it writes `minCliVersion` into the installed copy's `cli/VERSION`, standing in for a release checkout; `check-vsix.mjs` (without `--min-cli`) and `verify-release.sh` (dry run) only warn in that case.
- The publish workflow has two jobs (`build` = verify + package, `publish`) instead of three; the verify logic lives in `packages/vscode/scripts/verify-release.sh` so bats can test it (shellcheck'd by `make lint`; `test/publish-vscode.bats` also checks that `release.yml` and `ci.yml` have no tag triggers).
- New dev dependencies of `packages/vscode`: `@vscode/vsce` 4 (packaging and publishing), `ovsx` 1 (publishing), `yauzl` 3 (reading the `.vsix` in `check-vsix.mjs`; already a `vsce` dependency). The root `overrides` lift `vsce`'s `minimatch` to 11 (10.x has open advisories); `npm audit` reports 0 vulnerabilities.
- The status tree shows where the CLI comes from (`bundled`, `setting` or `path`) next to its version.

---

### D5 — `feat/mcp-server`

#### T5.1: MCP package scaffold and root resolution

**What**: `packages/mcp` (`package.json` with `bin`, `gitflowToolkit.minCliVersion`, deps `@modelcontextprotocol/sdk` pinned + `zod`), `roots.ts` (normalize, realpath, inside-root check, multi-root rules).
**Where**: `packages/mcp/{package.json,tsconfig.json,src/roots.ts}`, `packages/mcp/test/roots.test.ts`
**Depends on**: T4.4 (D4 merged)
**Requirement**: MCP-04

**Done when**:

- [x] `../` escapes, symlinks pointing outside, sibling-prefix paths (`/repo-evil` vs `/repo`) rejected
- [x] Several roots + no `repository` → error listing roots
- [x] SDK API names (`McpServer.registerTool`, stdio and in-memory transports) verified against the pinned version and noted in design
- [x] Gate check passes: `npm test -w packages/mcp`

**Tests**: unit
**Gate**: pkg-quick

**Commit**: `feat(mcp): scaffold the MCP server package`

---

#### T5.2: Tools

**What**: `tools.ts` + `server.ts` — five tools with zod input schemas, annotations per design, handlers calling the client, structured + text results, `isError` on CLI failure.
**Where**: `packages/mcp/src/{tools,server}.ts`, `packages/mcp/test/tools.test.ts`
**Depends on**: T5.1
**Requirement**: MCP-01, MCP-02, MCP-03, MCP-05

**Done when**:

- [x] In-memory client: `listTools` returns five tools with the exact annotations table
- [x] `gitflow_start` rejects invalid `name`, `major`+`version`, `name` on release (schema or handler error, no spawn)
- [x] Fake client failure → `isError:true`, message + exit code
- [x] Gate check passes: `npm test -w packages/mcp`

**Tests**: unit
**Gate**: pkg-quick

**Commit**: `feat(mcp): expose gitflow commands as MCP tools`

---

#### T5.3: Stdio entry point and bundle

**What**: `bin.ts` (argv `--root`, `--cli`; env `GITFLOW_CLI`; stdio transport; logs to stderr only), esbuild bundle `dist/bin.js` with shebang; `npm pack` content check.
**Where**: `packages/mcp/src/bin.ts`, `packages/mcp/esbuild.mjs`, `packages/mcp/test/bin.test.ts`
**Depends on**: T5.2
**Requirement**: MCP-06

**Done when**:

- [x] Spawned `node dist/bin.js --root <tmp repo> --cli <repo>/bin/gitflow` answers `initialize` + `tools/call gitflow_status` over stdio (test with the SDK client over a child process)
- [x] Nothing but protocol messages on stdout
- [x] `npm pack --dry-run -w packages/mcp` lists only `dist/`, `README.md`, `LICENSE`, `package.json`
- [x] Gate check passes: `npm run check`

**Tests**: integration
**Gate**: pkg-full

**Commit**: `feat(mcp): add the stdio entry point`

---

#### T5.4: Registration from the VS Code extension [P]

**What**: `packages/vscode/src/mcp.ts` + `contributes.mcpServerDefinitionProviders`; bundle `dist/mcp.js` into the `.vsix`; runtime feature detection; definition with `process.execPath` + `ELECTRON_RUN_AS_NODE=1` (fallback `node`), bundled CLI and repository roots; change event on repository changes; local type shim.
**Where**: `packages/vscode/src/mcp.ts`, `packages/vscode/src/types/vscode-mcp.d.ts`, `packages/vscode/package.json`, `packages/vscode/esbuild.mjs`, `packages/vscode/test/unit/mcp.test.ts`, `packages/vscode/test/integration/mcp.test.ts`
**Depends on**: T5.3
**Requirement**: MCP-07

**Done when**:

- [x] Unit: API absent → no registration, one log line; present → definition with expected command/args/env
- [x] Integration (VS Code 1.101+; run on 1.149.0, and 1.85.0 for the skip): provider registered; server process starts and lists tools
- [x] Cursor behavior recorded in design Risks (still to verify: not tried in Cursor)
- [x] Gate check passes: `npm run check` + ext-integration

**Tests**: unit + integration
**Gate**: pkg-full + ext-integration

**Commit**: `feat(vscode): register the gitflow MCP server`

---

#### T5.5: MCP docs and publish workflow [P]

**What**: `packages/mcp/README.md` (tools, annotations, Cursor `.cursor/mcp.json`, Claude Code `claude mcp add` / `.mcp.json`, VS Code), `.github/workflows/publish-mcp.yml` (`mcp-v*` tags, same verify steps, `npm publish --access public --provenance`, `NPM_TOKEN` documented), root README link.
**Where**: `packages/mcp/README.md`, `.github/workflows/publish-mcp.yml`, `README.md`
**Depends on**: T5.3
**Requirement**: MCP-06, MCP-08

**Done when**:

- [ ] Config snippets validated by hand in Cursor and Claude Code (record versions) — not done: no Cursor or Claude Code session to try them; the VS Code `.vscode/mcp.json` key (`servers`) and the Claude Code syntax were checked against their current docs, the Cursor snippet is marked "to verify" in the README
- [x] Dry-run (`npm publish --dry-run`) step green — run locally on the packed tarball; the workflow step runs on the first dispatch from the default branch
- [x] Actions pinned by SHA

**Tests**: none (docs, CI config)
**Gate**: dry-run workflow green

**Commit**: `docs(mcp): document the MCP server and publish it on mcp-v tags`

---

#### T5.6: Close the feature

**What**: Spec traceability → Verified with test files; STATE.md decisions AD-013..AD-017 and lessons; ROADMAP status; `docs/design.md` "Distribution" updated (extension + MCP package; CLI still git-only).
**Where**: `.specs/features/ide-integration/spec.md`, `.specs/project/STATE.md`, `.specs/project/ROADMAP.md`, `docs/design.md`
**Depends on**: T5.4, T5.5
**Requirement**: all (traceability)

**Done when**:

- [x] Coverage line updated: 64/64 mapped, 60 verified, 4 waiting for the first publish runs (PKG-03, PKG-04, VERS-04, MCP-06)
- [x] Gate check passes: `make check` and `npm run check`

**Tests**: none (docs)
**Gate**: full + pkg-full

**Verify (deliverable D5)**:

```sh
npm ci && npm run check
npx -y @modelcontextprotocol/inspector node packages/mcp/dist/bin.cjs --root . --cli bin/gitflow
```

**Commit**: `docs: record the IDE integration decisions`

**Notes (as built)**:

- SDK `@modelcontextprotocol/sdk` 1.32.2 and `zod` 4.6.7, pinned exactly, as dev dependencies: `dist/bin.cjs` bundles them (no runtime dependencies). New dev dependencies: those two and `esbuild` in `packages/mcp`, the SDK in `packages/vscode` (host tests); `npm audit` reports 0 vulnerabilities.
- The npm package bundles the CLI of its commit (`cli/`, copied on `npm pack`), like the extension: resolution `--cli` → `GITFLOW_CLI` → bundled → `PATH`; spec MCP-06 and AD-017 updated. The bin is `gitflow-toolkit-mcp` instead of `gitflow-mcp`.
- T5.3's `npm pack --dry-run` check became `npm run package -w packages/mcp` (= `npm pack` + `scripts/check-pack.mjs`: allowlist `package.json`, `README.md`, `CHANGELOG.md`, `LICENSE`, `dist/bin.cjs`, `cli/**`; no runtime dependencies; the server and the bundled CLI run), also run by CI's `packages` job.
- `bin.test.ts` rebuilds the bundle, copies the CLI with `copy-cli.mjs` and, while `develop` reports the previous CLI (0.3.0 < 0.4.0, AD-015), writes `minCliVersion` into the copy's `VERSION`, as `runPackaged.ts` does; it uses `StdioClientTransport` for the SDK client test and a raw child process for the stdout-only check.
- The publish checks moved to `scripts/verify-package-release.sh <vscode|mcp>` (output `artifact` instead of `vsix`), tested by `test/publish-vscode.bats` and `test/publish-mcp.bats`.
- T5.4: no `src/types/vscode-mcp.d.ts`; `mcp.ts` declares the API types it uses. `engines.vscode` stays `^1.85.0`. The extension's `dist/mcp.js` is built by the MCP package's `esbuild.mjs`; the `.vsix` grows from about 56 KB to 330 KB. `packaged.test.ts` also starts the packaged server with the bundled CLI.
- T5.5 was split into `docs(mcp): ...` and `ci: publish the MCP server on mcp-v tags`.

---

## Parallel Execution Map

```
Phase 1 (D1):  T1.1 → T1.2 → { T1.3, T1.4, T1.5 } [P] → T1.6 → T1.7 → T1.8
Phase 2 (D2):  T2.1 → T2.2 → { T2.3, T2.4, T2.5 } [P] → T2.6 → T2.7
Phase 3 (D3):  T3.1 → T3.2 → { T3.3, T3.4, T3.5, T3.6, T3.7 } [P] → T3.8 → T3.9
Phase 4 (D4):  T4.1 → T4.2 → T4.3 → T4.4
Phase 5 (D5):  T5.1 → T5.2 → T5.3 → { T5.4, T5.5 } [P] → T5.6
```

All `[P]` tasks touch disjoint files and use parallel-safe test types (bats integration tests own their temp repos; vitest unit tests have no shared state). Phases never overlap: each phase is one PR merged before the next starts.

---

## Task Granularity Check

| Task | Scope | Status |
| --- | --- | --- |
| T1.1 | 1 new lib file + its tests | ✅ Granular |
| T1.2 | flag handling across entry point + 3 core functions | ⚠️ OK (cohesive: one mechanism) |
| T1.3 / T1.4 / T1.5 | results of one command (T1.4: finish+sync share `pr_open`) | ✅ / ⚠️ OK / ✅ |
| T1.6 | 1 command + helper extraction | ⚠️ OK (extraction exists only for this command) |
| T1.7 | 1 field group | ✅ Granular |
| T1.8 | e2e + docs | ⚠️ OK (closing task) |
| T2.1 | workspace config files | ⚠️ OK (must land together or the toolkit's own flow breaks) |
| T2.2–T2.6 | 1–2 modules each | ✅ Granular |
| T2.7 | CI + docs | ✅ Granular |
| T3.1 | scaffold | ⚠️ OK (manifest + harness are inseparable) |
| T3.2 | 4 small modules behind one store | ⚠️ OK (cohesive) |
| T3.3–T3.7 | 1 UI surface each | ✅ Granular |
| T3.8, T3.9 | wiring; smoke suite | ✅ Granular |
| T4.1–T4.4 | 1 concern each | ✅ Granular |
| T5.1–T5.6 | 1 concern each | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagram Shows | Status |
| --- | --- | --- | --- |
| T1.1 | None | start of Phase 1 | ✅ Match |
| T1.2 | T1.1 | T1.1 → T1.2 | ✅ Match |
| T1.3 | T1.2 | T1.2 → T1.3 | ✅ Match |
| T1.4 | T1.2 | T1.2 → T1.4 | ✅ Match |
| T1.5 | T1.2 | T1.2 → T1.5 | ✅ Match |
| T1.6 | T1.3, T1.4, T1.5 | {T1.3,T1.4,T1.5} → T1.6 | ✅ Match |
| T1.7 | T1.6 | T1.6 → T1.7 | ✅ Match |
| T1.8 | T1.7 | T1.7 → T1.8 | ✅ Match |
| T2.1 | T1.8 | D1 → D2 | ✅ Match |
| T2.2 | T2.1 | T2.1 → T2.2 | ✅ Match |
| T2.3 / T2.4 / T2.5 | T2.2 | T2.2 → each | ✅ Match |
| T2.6 | T2.3, T2.4, T2.5 | {…} → T2.6 | ✅ Match |
| T2.7 | T2.6 | T2.6 → T2.7 | ✅ Match |
| T3.1 | T2.7 | D2 → D3 | ✅ Match |
| T3.2 | T3.1 | T3.1 → T3.2 | ✅ Match |
| T3.3–T3.7 | T3.2 | T3.2 → each | ✅ Match |
| T3.8 | T3.3–T3.7 | {…} → T3.8 | ✅ Match |
| T3.9 | T3.8 | T3.8 → T3.9 | ✅ Match |
| T4.1 | T3.9 | D3 → D4 | ✅ Match |
| T4.2 / T4.3 / T4.4 | previous | chain | ✅ Match |
| T5.1 | T4.4 | D4 → D5 | ✅ Match |
| T5.2 / T5.3 | previous | chain | ✅ Match |
| T5.4 / T5.5 | T5.3 | T5.3 → each | ✅ Match |
| T5.6 | T5.4, T5.5 | {T5.4,T5.5} → T5.6 | ✅ Match |

`[P]` siblings never depend on each other (T1.3/4/5, T2.3/4/5, T3.3–7, T5.4/5).

---

## Test Co-location Validation

| Task | Code Layer Created/Modified | Matrix Requires | Task Says | Status |
| --- | --- | --- | --- | --- |
| T1.1 | new pure lib (`lib/json.sh`, like `semver`) | unit | unit | ✅ OK |
| T1.2 | `bin/gitflow` dispatch, `lib/core.sh` | integration | integration | ✅ OK |
| T1.3–T1.5 | `lib/commands/*`, `lib/pr.sh` | integration | integration | ✅ OK |
| T1.6, T1.7 | `lib/commands/status.sh`, `lib/git.sh` | integration | integration | ✅ OK |
| T1.8 | full cycle + docs | e2e | e2e | ✅ OK |
| T2.1 | config files + bats self/regression tests | integration | integration | ✅ OK |
| T2.2–T2.5 | `packages/client` modules | unit (added by T2.7) | unit | ✅ OK |
| T2.6 | client facade | unit + integration smoke | unit + integration | ✅ OK |
| T2.7 | CI config, docs | none | none | ✅ OK |
| T3.1 | extension manifest/wiring | unit + ext-integration | unit + integration | ✅ OK |
| T3.2–T3.8 | extension logic behind ports | unit | unit | ✅ OK |
| T3.9 | extension host behavior | ext-integration | integration | ✅ OK |
| T4.1, T4.2 | packaging, bundled CLI | unit (+ integration for T4.2) | unit / unit + integration | ✅ OK |
| T4.3, T4.4 | docs, CI config | none | none | ✅ OK |
| T5.1, T5.2 | `packages/mcp` logic | unit | unit | ✅ OK |
| T5.3 | stdio process | integration | integration | ✅ OK |
| T5.4 | extension registration | unit + ext-integration | unit + integration | ✅ OK |
| T5.5, T5.6 | docs, CI config | none | none | ✅ OK |

The rows for `packages/*` depend on the TESTING.md update in T2.7; tasks T2.2–T2.6 already follow them.

---

## Tools per task (to confirm before Execute)

- MCP: `context7` for `@modelcontextprotocol/sdk`, VS Code API, `@vscode/vsce`, `ovsx` (T3.1, T4.4, T5.1, T5.4); GitHub MCP for PRs (fallback `gh`).
- Skills: `tdd-feature` / `development` (all code tasks), `commit` (messages), `dependency-audit` (T2.1, T3.1, T5.1: new npm dependencies), `security-review` (T2.4 process spawning, T5.1 root resolution, T4.4/T5.5 publishing secrets).
