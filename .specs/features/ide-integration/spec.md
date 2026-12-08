# IDE Integration Specification

## Problem Statement

The toolkit is only usable from a terminal. Developers who live in VS Code or Cursor leave the editor to start, finish and sync branches, cannot see at a glance which branch type they are on or which version the next release or hotfix will get, and AI assistants in those editors can only drive the flow by scraping human-oriented terminal output. This feature makes the CLI machine-readable and builds thin integrations on top of it (a TypeScript client, a VS Code/Cursor extension and an MCP server) without moving any flow logic out of the CLI.

## Goals

- [x] Every command can return one well-formed JSON document on stdout (`--json`), and a new `gitflow status` exposes the repository state the IDE needs; human output is unchanged when `--json` is absent.
- [x] The CLI stays the single source of truth: no wrapper re-implements branch naming, base selection, version resolution or pull-request logic. Wrappers spawn `gitflow` through `child_process.spawn` (no shell) and parse JSON.
- [x] A developer can run every gitflow command from VS Code or Cursor in at most three interactions (open the view or command palette, pick the action, confirm), with the result (branch, version, pull request URL) shown in the editor.
- [x] An MCP-capable assistant (VS Code Copilot agent mode, Cursor, Claude Code) can read the gitflow status and run the commands through typed tools with explicit read-only and destructive annotations.
- [x] CLI users are unaffected: `make install`, `install.sh`, the toolkit's own release flow and the "only `git` and `bash`" promise keep working unchanged.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Merging pull requests from the IDE or the MCP server | AD-004: the toolkit never merges; wrappers inherit that rule. |
| Re-implementing any flow rule in TypeScript (naming, bases, versions) | The CLI is the single source of truth; wrappers only pre-validate input for UX and the CLI re-validates. |
| JetBrains, Neovim, Zed or other editors | VS Code API covers VS Code and Cursor; other editors can use the MCP server or the CLI. |
| Web extensions (vscode.dev, github.dev) | No process spawning in the web extension host; the CLI cannot run there. |
| Native Windows shell without Git for Windows; WSL remote handling beyond what VS Code Remote already provides | The CLI is bash; Git for Windows bash is the only supported Windows runtime (see Risks). In VS Code Remote (WSL/SSH/containers) the extension runs on the remote side, where bash exists. |
| Machine-readable error codes per failure (`dirty_tree`, `release_open`, ...) | Deferred: v1 JSON carries the exit code and the CLI message; `schemaVersion` allows adding `error.code` later without breaking clients. |
| Publishing the TypeScript client as its own npm package | It is bundled into the extension and the MCP server; publish later if third parties ask. |
| Distributing the CLI itself through npm | AD-003 stays for the CLI; the extension and the MCP package each bundle a copy of the CLI of their commit, without installing a `gitflow` command (AD-016, AD-017). |
| Creating marketplace publisher accounts, npm scopes or repository secrets | Organizational actions; this feature documents what is needed. |
| Telemetry | Not needed; would require a privacy review. |

---

## User Stories

### P1: Machine-readable CLI output ⭐ MVP

**User Story**: As an integration author, I want every gitflow command to optionally print one JSON document describing its result, so that wrappers never parse human text.

**Why P1**: Every other deliverable depends on it; without it wrappers would duplicate logic or scrape text.

**Acceptance Criteria**:

1. WHEN `--json` appears among the arguments of `start`, `finish`, `sync`, `tag` or `status` THEN the system SHALL print exactly one JSON object on stdout and nothing else, and SHALL send every human message (info, warnings, git/gh output) to stderr.
2. WHEN `--json` is absent THEN the system SHALL keep stdout, stderr and exit codes byte-for-byte identical to the previous release for the same scenario.
3. WHEN a command succeeds in JSON mode THEN the object SHALL contain `schemaVersion` (integer, `1`), `command`, `ok: true`, `exitCode: 0`, `result` (command-specific object), `warnings` (array of strings) and `error: null`.
4. WHEN a command fails in JSON mode (precondition, operation or usage error) THEN the object SHALL contain `ok: false`, `exitCode` equal to the process exit code (`1` or `2`), `error.message` with the same text the human mode prints after `gitflow: error: `, and `result` holding every field already known at the time of the failure (e.g. a release branch kept locally after a failed push). `result` is always an object (`{}` when nothing is known yet). An unexpected failure with no `gitflow: error:` message (e.g. a git command stopping the script) is reported with its own exit status and `error.message` `exited with status N`.
5. WHEN any string value contains `"`, `\`, control characters (U+0000–U+001F) or non-ASCII UTF-8 THEN the system SHALL escape it so the output parses with a standard JSON parser and round-trips to the original text.
6. WHEN `start` succeeds THEN `result` SHALL include `branch`, `type`, `base` (remote-tracking ref used), `pushed` and, for `release`/`hotfix`, `version` and `commit`.
7. WHEN `finish` or `sync` completes THEN `result` SHALL include `base`, `head`, `pushed` (finish) or `upToDate` (sync), `pullRequest` (`{url, state: "created"|"existing"}` or `null`), `compareUrl` (string or `null`) and `mergeMethod` (`"merge"` or `"rebase"`). `compareUrl` is the URL the human mode prints when `gh` is unavailable on a GitHub remote; it is `null` when `gh` handled the pull request or the remote is not on GitHub.
8. WHEN `tag` completes THEN `result` SHALL include `tag`, `version`, `commit`, `created` and `pushed`; `created` and `pushed` report what this run did (a second run on a tag already on the remote reports both `false`).
9. WHEN `--json` is combined with `--help` THEN help SHALL win and print human text (unchanged HELP behavior); `gitflow --version` SHALL stay plain text and `gitflow help` SHALL ignore `--json`.
10. The JSON output SHALL be produced with `bash` built-ins and the existing dependencies only (no `jq`, `node` or `python3` in the core path), on bash 3.2+.

**Independent Test**: In a bats scenario, run `gitflow start release --json`, parse stdout with `python3 -c 'import json,sys; json.load(sys.stdin)'` and assert `result.branch == "release/1.5.0"`, `result.pushed == true`, and stderr contains the human messages.

---

### P1: Repository status command ⭐ MVP

**User Story**: As a developer (or an IDE showing my state), I want `gitflow status` to report where I am in the flow, so that I know which actions apply and which versions they will produce.

**Why P1**: The IDE tree, status bar and MCP `gitflow_status` tool are built on it; it is the read-only entry point.

**Acceptance Criteria**:

1. WHEN I run `gitflow status` inside a repository THEN the system SHALL print a human summary and exit zero, never modifying the repository, refs or the remote.
2. WHEN I run `gitflow status --json` THEN `result` SHALL include: `cliVersion`, `repoRoot`, `gitDir`, `gitCommonDir` (absolute, for file watchers), `branch` (name or `null` when detached), `branchType` (`feat|bugfix|chore|docs|release|hotfix|main|develop|other|detached`), `operation` (`rebase|merge|cherry-pick|revert|bisect` or `null`), `clean` (boolean), `config` (effective `mainBranch`, `developBranch`, `remote`, `tagPrefix`), `version` (`{current, file, adapter}` from the working tree), `openRelease` (branch name or `null`), `openHotfixes` (array), `next` (`{release, majorRelease, hotfix}`), `remote` (`{name, url, webUrl}`), `gh` (`{installed, authenticated}`).
3. WHEN run without `--fetch` THEN the system SHALL use only local refs (no network access except the optional `gh auth status` check); WHEN `--fetch` is given THEN it SHALL fetch first and fail as `git_fetch` does when offline.
4. WHEN a single field cannot be computed (no version file, several version files, missing `develop` on the remote, no remote) THEN the system SHALL set that field to `null`, add a warning naming the cause, and still exit zero.
5. WHEN HEAD is detached or an operation is in progress THEN the system SHALL report it (`branchType: "detached"`, `operation`) instead of failing.
6. WHEN run outside a git work tree THEN the system SHALL exit 1 with the existing "not inside a git work tree" error.
7. WHEN computing `next.release`, `next.majorRelease` and `next.hotfix` THEN the system SHALL reuse the existing resolver (`resolve_next`) so the values equal what `start release`, `start release --major` and `start hotfix` would produce with the same refs.

**Independent Test**: In a scenario at `1.4.2` with `hotfix/1.4.3` on the remote, run `gitflow status --json` and assert `next.release == "1.5.0"`, `next.hotfix == "1.4.4"`, `openHotfixes == ["hotfix/1.4.3"]`.

---

### P2: Action availability hints

**User Story**: As an IDE, I want `status` to tell me which commands make sense right now and why the others do not, so that I enable buttons without re-implementing the rules.

**Why P2**: The extension can show all actions and let the CLI refuse; hints improve UX but are not required for correctness.

**Acceptance Criteria**:

1. WHEN `status --json` runs THEN `result.actions` SHALL contain, for `startWork`, `startRelease`, `startHotfix`, `finish`, `sync` and `tag`, an object `{available: boolean, reason: string|null}`.
2. The hints SHALL be computed by the same shell functions the commands use for their preconditions where those functions exist (branch-type matching, clean tree, open release), and SHALL be documented as advisory: the command re-validates on execution. Checks that need the network (fetch) are skipped; `sync` is reported unavailable when there is nothing to sync, and `startRelease`/`startHotfix` when the next version cannot be computed (the reason is the resolver's message).

**Independent Test**: On `develop` with a dirty tree, assert `actions.startRelease.available == false` and `reason` mentions uncommitted changes.

---

### P1: TypeScript client ⭐ MVP

**User Story**: As the author of the extension and the MCP server, I want one typed library that locates and runs the CLI, so that both wrappers behave identically and contain no CLI-specific parsing.

**Why P1**: Shared by the extension and the MCP server; isolates process spawning, platform quirks and version checks.

**Acceptance Criteria**:

1. WHEN a caller creates a client THEN it SHALL resolve the CLI in this order: explicit `cliPath` option, `bundledCliPath` option, `gitflow` found on `PATH`; WHEN none is found THEN it SHALL throw `CliNotFoundError` listing the locations tried.
2. WHEN running a command THEN the client SHALL spawn it with `child_process.spawn` (never a shell), passing `--json`, the given working directory, and arguments as an array; on POSIX it SHALL run `bash <cli>` (no reliance on the executable bit) and on Windows `<git-bash> <cli>`. On POSIX the child runs in its own process group so that a timeout or abort also stops the git and gh processes it started; on Windows the client stops the child's process tree (`taskkill /T /F`) for the same effect. On Windows the client SHALL build the command line so that Git for Windows bash (MSYS2 runtime) receives every argument verbatim, rejecting with an error only what that runtime cannot receive unaltered (a quoted argument over 4096 characters).
3. WHEN on Windows THEN the client SHALL resolve bash from: the `bashPath` option, then Git for Windows derived from the `git` executable location, then the standard install locations; it SHALL never pick `C:\Windows\System32\bash.exe` (WSL launcher); WHEN none is found THEN it SHALL throw `BashNotFoundError`.
4. WHEN the CLI exits THEN the client SHALL parse stdout as the JSON document of the JSON story and return a typed result (`StatusResult`, `StartResult`, `FinishResult`, `SyncResult`, `TagResult`); WHEN `ok` is false THEN it SHALL throw `GitflowCommandError` carrying `exitCode`, `message`, partial `result` and captured stderr; `exitCode` 2 SHALL map to `GitflowUsageError` (a subclass).
5. WHEN stdout is not a single valid JSON document or `schemaVersion` is unsupported THEN the client SHALL throw `CliProtocolError` including the first bytes of stdout and stderr.
6. WHEN first used THEN the client SHALL run `gitflow --version` once per resolved CLI path and compare it to the package's declared minimum CLI version; WHEN lower or unparsable THEN it SHALL throw `CliVersionError` naming both versions and how to update.
7. WHEN a timeout or an `AbortSignal` fires THEN the client SHALL kill the process and throw `CliTimeoutError`/`CliAbortedError`.
8. The client SHALL set `GIT_TERMINAL_PROMPT=0` in the child environment (and otherwise inherit the caller's environment) so that git never blocks on an invisible credential prompt.
9. The client SHALL accept a `name` argument for work branches as an opaque string and SHALL NOT duplicate naming rules beyond exporting the documented regex `^[a-z0-9][a-z0-9._-]*$` as a UX helper.

**Independent Test**: Vitest suite running the client against a fake CLI script that echoes canned JSON, exit codes, malformed output and sleeps; plus one smoke test against the real `bin/gitflow` in a temporary repository.

---

### P1: Workspace layout and release isolation ⭐ MVP

**User Story**: As a maintainer, I want the TypeScript packages to live in this repository without changing how the CLI is installed, released or version-detected.

**Why P1**: A root `package.json` would otherwise break the toolkit's own `gitflow start release` (auto-detection would find both `package.json` and `VERSION`).

**Acceptance Criteria**:

1. WHEN the root `package.json` (npm workspaces, `"private": true`) is added THEN the repository SHALL also contain a `.gitflow-toolkit` with `version_adapter=text`, so `gitflow` on this repository keeps reading and bumping `VERSION` only.
2. WHEN `make install` or `install.sh` runs THEN the installed tree SHALL contain the same files as before (`bin lib adapters VERSION LICENSE` for `make install`; `install.sh` keeps working from a clone, whose extra `packages/` directory is ignored).
3. WHEN a developer runs `npm ci` at the root THEN `node_modules/`, build outputs and `.vsix` files SHALL be ignored by git (`.gitignore`), so `git_assert_clean` keeps passing for the toolkit's own flow.
4. WHEN CI runs THEN a `packages` job SHALL run lint, type-check and unit tests for every workspace package, and the existing `check` jobs SHALL keep running unchanged.
5. WHEN a package-only tag (`vscode-vX.Y.Z`, `mcp-vX.Y.Z`) exists THEN the CLI's version resolution and `install.sh` latest-tag lookup SHALL ignore it.

**Independent Test**: In CI, run `bin/gitflow status --json` at the repository root and assert `version.adapter == "text"` and `version.current` equals the content of `VERSION`; run the existing `install.bats`.

---

### P1: VS Code / Cursor extension ⭐ MVP

**User Story**: As a developer in VS Code or Cursor, I want a gitflow view and commands in the editor, so that I can follow the flow without a terminal.

**Why P1**: It is the user-facing goal of the feature.

**Acceptance Criteria**:

1. WHEN the extension is installed THEN it SHALL contribute an Activity Bar container "Gitflow" with two views: "Status" (tree of the `status` result: branch and type, version, next versions, open release/hotfixes, clean tree, remote, gh) and "Actions" (one item per command, disabled-looking with a tooltip when the P2 hint says unavailable).
2. The extension SHALL contribute commands `gitflow.status.refresh`, `gitflow.start.work`, `gitflow.start.release`, `gitflow.start.hotfix`, `gitflow.finish`, `gitflow.sync`, `gitflow.tag`, `gitflow.openPullRequest`, `gitflow.showOutput`, all reachable from the command palette with a "Gitflow:" category.
3. WHEN `gitflow.start.work` runs THEN the system SHALL ask for the type with a QuickPick (`feat`, `bugfix`, `chore`, `docs`) and for the name with an InputBox validating `^[a-z0-9][a-z0-9._-]*$` as the user types; the CLI remains the authority on rejection.
4. WHEN `gitflow.start.release` runs THEN the system SHALL offer a QuickPick with "Next minor (`<next.release>`)", "Next major (`<next.majorRelease>`)" and "Explicit version…" (InputBox validating `X.Y.Z`).
5. WHEN an action pushes or opens a pull request (`start release`, `start hotfix`, `finish`, `sync`, `tag`) THEN the system SHALL show a modal confirmation naming the branch/tag and remote before running; cancelling SHALL run nothing.
6. WHEN a command succeeds THEN the system SHALL show a notification with the outcome and, when a pull request or compare URL exists, an "Open Pull Request" button that opens it with `vscode.env.openExternal`; WHEN it fails THEN it SHALL show the CLI error message and a "Show Output" button.
7. The extension SHALL write every invocation (arguments, duration, exit code, stderr) to an output channel "Gitflow", never logging environment variables or tokens.
8. The extension SHALL show a status bar item with the current branch type and version for the repository of the active editor (or the single repository); clicking it SHALL open a QuickPick of actions.
9. WHEN the git state changes (HEAD, refs, index, fetch) THEN the views and status bar SHALL refresh, debounced, without user action; a manual refresh command SHALL also exist.
10. WHEN the workspace has several folders THEN the system SHALL show one root node per distinct repository (folders resolving to the same `repoRoot` collapse into one), and commands SHALL ask which repository to use unless invoked from a node or only one repository exists.
11. WHEN a command is already running for a repository THEN the system SHALL refuse a second mutating command for that repository until the first finishes, and SHALL show progress (`withProgress`) while running.
12. WHEN the CLI cannot be found, bash is missing (Windows) or the CLI is older than the minimum THEN the system SHALL show one actionable error (install link or setting to change) instead of failing per command.
13. The extension SHALL provide settings `gitflow.cliPath` (override), `gitflow.bashPath` (Windows override), `gitflow.statusFetch` (default `false`) and `gitflow.timeoutSeconds`.

**Implementation notes (D3)**:

- `gitflow.openPullRequest` opens the last pull request or compare URL returned by `finish` or `sync` for that repository in the current session; when there is none it says so (status carries no pull request, and the extension never computes one).
- The status bar item runs an extra command, `gitflow.showActions` ("Gitflow: Show Actions"), which opens the actions QuickPick (EXT-08).
- `gitflow.timeoutSeconds` (default 120, minimum 5) applies to every command; status refreshes use at most 30 seconds.
- `start feat|bugfix|chore|docs` does not push, so only `start release`, `start hotfix`, `finish`, `sync` and `tag` ask for confirmation (EXT-05).
- The extension runs the CLI with `GIT_OPTIONAL_LOCKS=0`, so a status refresh never rewrites the index it watches; it opens only `http(s)` URLs; it does not run in untrusted (Restricted Mode) or virtual workspaces.
- The client gained an `onCommand` observer (argv, cwd, duration, exit code, signal, stderr, warnings, error; never the environment) that the output channel uses (EXT-07).
- Without the built-in Git extension (`vscode.git`), the watcher falls back to file watchers on `gitDir`/`gitCommonDir` (EXT-09); saving a file also schedules a refresh.

**Independent Test**: With a fake CLI configured through `gitflow.cliPath`, run the extension in the VS Code test host, execute `gitflow.start.work` with stubbed QuickPick/InputBox answers and assert the fake CLI received `start feat my-branch --json` in the right working directory.

---

### P1: Extension packaging and publishing ⭐ MVP

**User Story**: As a developer, I want to install the extension from the VS Code Marketplace or Open VSX and have it work without installing the CLI separately.

**Why P1**: Without distribution the extension is not usable by the target audience (Cursor installs from Open VSX).

**Acceptance Criteria**:

1. WHEN the extension is packaged THEN the `.vsix` SHALL contain a copy of `bin`, `lib`, `adapters`, `VERSION` and `LICENSE` from the same commit, and the client SHALL use it as `bundledCliPath` (after the `gitflow.cliPath` override, before `PATH`).
2. WHEN running on macOS/Linux after installation THEN the bundled `bin/gitflow` and `adapters/*` SHALL be executable (the extension restores the executable bit on activation if the installer dropped it).
3. WHEN a tag `vscode-vX.Y.Z` is pushed THEN a GitHub Actions workflow SHALL verify that `X.Y.Z` equals `packages/vscode/package.json` `version` and that the tagged commit is on `main`, run the package checks, build the `.vsix` once, and publish that same file to the VS Code Marketplace (`vsce publish`) and Open VSX (`ovsx publish`).
4. WHEN `VSCE_PAT` or `OVSX_PAT` is missing THEN the corresponding publish step SHALL fail with a message naming the secret; the workflow SHALL attach the `.vsix` to a GitHub release (or workflow artifact) regardless.
5. The extension SHALL have its own README (marketplace page), CHANGELOG, LICENSE and icon, and the root README SHALL link to it.
6. The `.vsix` SHALL NOT contain `node_modules`, tests, TypeScript sources or files outside the extension's `files`/`.vscodeignore` allowlist.

**Independent Test**: `npm run package -w packages/vscode`, then `unzip -l` the `.vsix` and assert `extension/cli/bin/gitflow` and `extension/cli/VERSION` exist; install it with `code --install-extension` in CI's test host and run the smoke suite.

---

### P2: MCP server

**User Story**: As a developer using an AI assistant, I want gitflow exposed as MCP tools, so that the assistant can check my flow state and run gitflow commands with my confirmation.

**Why P2**: High value for AI-assisted workflows, but the extension and CLI already cover manual use.

**Acceptance Criteria**:

1. WHEN started over stdio THEN the server SHALL expose tools `gitflow_status`, `gitflow_start`, `gitflow_finish`, `gitflow_sync` and `gitflow_tag`, each calling the TypeScript client and returning the CLI `result` as structured content plus a short text summary.
2. Each tool SHALL declare an input schema: `gitflow_start` takes `type` (enum of the six types), `name` (required for work types, pattern `^[a-z0-9][a-z0-9._-]*$`), `major` and `version` (release only, mutually exclusive); all tools take an optional `repository`.
3. Tool annotations SHALL be: `gitflow_status` → `readOnlyHint: true`, `openWorldHint: false`; `gitflow_start`, `gitflow_finish`, `gitflow_sync`, `gitflow_tag` → `readOnlyHint: false`, `destructiveHint: true`, `openWorldHint: true`, plus `idempotentHint: true` for `finish`, `sync` and `tag` (they reuse an existing PR/tag) and `false` for `start`.
4. WHEN `repository` is given THEN it SHALL resolve to a path equal to or inside one of the server roots (`--root` arguments, default the process working directory); otherwise the tool SHALL return an error result without running the CLI. WHEN several roots exist and `repository` is omitted THEN the tool SHALL return an error listing them.
5. WHEN the CLI fails THEN the tool SHALL return an error result (`isError: true`) with the CLI message and exit code, not a protocol error.
6. The server SHALL be published to npm with a `bin` so that `npx -y <package>` starts it, and SHALL resolve the CLI through `--cli <path>`, `GITFLOW_CLI`, the copy of the CLI bundled with the package, or `PATH`, in that order (AD-017).
7. WHEN the VS Code extension is active on a VS Code version that supports MCP server definition providers THEN it SHALL register the bundled server through `vscode.lm.registerMcpServerDefinitionProvider` and `contributes.mcpServerDefinitionProviders`, passing the bundled CLI path and the workspace repositories as roots; on editors without that API it SHALL skip registration silently and log it.
8. The docs SHALL show how to register the server in Cursor (`.cursor/mcp.json`) and Claude Code (`claude mcp add` / `.mcp.json`).

**Implementation notes (D5)**:

- Package `@codibre/gitflow-toolkit-mcp`, bin `gitflow-toolkit-mcp` (the only bin, named after the package, so `npx -y @codibre/gitflow-toolkit-mcp` runs it). esbuild bundles the server, the client, the MCP SDK and zod into `dist/bin.cjs`: the package has no runtime dependencies. It ships `cli/` (the CLI of its commit, copied by `copy-cli.mjs` on `npm pack`).
- `repository` must resolve (symlinks followed) to a root or a folder inside one; a relative path is resolved against the only root and refused when there are several roots. `gitflow_start` checks `name`/`major`/`version` combinations before running anything; schema violations come back from the SDK as `isError` results too.
- On success the structured content is the CLI `result`; on a CLI failure it is `{error: {message, exitCode}, result}`. No `outputSchema` is declared: the CLI owns the result schema. Tool calls pass the request's abort signal to the client, so a cancelled call stops the CLI.
- The extension registers the provider only when `vscode.lm.registerMcpServerDefinitionProvider` and `vscode.McpStdioServerDefinition` exist (VS Code 1.101+, checked against `@types/vscode` 1.100/1.101); `engines.vscode` stays `^1.85.0`. The definition runs `dist/mcp.js` with `process.execPath` and `ELECTRON_RUN_AS_NODE=1` (verified in the extension host of VS Code 1.149.0 and with the installed `.vsix`), passes `--cli` (`gitflow.cliPath`, else the bundled CLI), `--bash` when set and one `--root` per workspace repository, and provides no server while there is none.
- Cursor: neither the extension registration nor the `.cursor/mcp.json` snippet has been tried in Cursor yet (open question 3).

**Independent Test**: Start the server with an in-memory/stdio client from the MCP SDK in a vitest test, list tools and assert annotations, call `gitflow_status` against a fake CLI and assert structured content.

---

### P1: Independent versioning of packages ⭐ MVP

**User Story**: As a maintainer, I want the CLI and each package to be versioned and released independently, so that an extension fix does not force a CLI release and vice versa.

**Why P1**: Must be settled before the first package ships; it shapes tags, CI and the release checklist.

**Acceptance Criteria**:

1. The CLI SHALL keep `VERSION` and `vX.Y.Z` tags created by the existing release flow (`release.yml` → `gitflow tag`); release and hotfix branches SHALL bump only `VERSION`.
2. Each package SHALL keep its own `version` in its `package.json`, bumped in its own pull request into `develop`, and SHALL be tagged `<package>-vX.Y.Z` (`vscode-v…`, `mcp-v…`) on a `main` commit by a maintainer.
3. Each package SHALL declare the minimum CLI version it supports (`gitflowToolkit.minCliVersion` in its `package.json`) and the client SHALL enforce it at runtime (TypeScript client story, criterion 6).
4. The extension SHALL bundle the CLI from the commit it is built from, so the bundled CLI version is the `VERSION` at the tagged commit; the publish workflow SHALL fail if that version is below `minCliVersion`.

**Independent Test**: In the publish workflow dry-run, tag mismatch and `VERSION < minCliVersion` both fail the job before publishing.

---

## Edge Cases

- WHEN a value printed in JSON comes from git or gh output with CRLF or ANSI color codes THEN the system SHALL strip the trailing CR and SHALL disable color for captured gh output (`NO_COLOR=1`/`GH_FORCE_TTY` unset) before encoding.
- WHEN `die` runs inside a command substitution subshell in JSON mode THEN the error message SHALL still reach the JSON document (the top-level process emits it on exit).
- WHEN the process is killed (SIGINT/SIGTERM) in JSON mode THEN stdout MAY be empty; the client SHALL treat empty stdout with a non-zero/signal exit as `CliProtocolError` with the signal name.
- WHEN `gh` is installed but `gh auth status` hangs (network) THEN `status` SHALL bound the check (the client timeout applies; the CLI does not add its own timer in v1 — to revisit if it proves slow).
- WHEN the repository path contains spaces or non-ASCII characters THEN the client and extension SHALL pass it as `cwd` and arguments without quoting issues (no shell).
- WHEN the workspace folder is a subfolder of a repository or a linked worktree (`.git` is a file) THEN the extension SHALL use `repoRoot` from `status` and still refresh on state changes.
- WHEN two windows run mutating commands on the same repository concurrently THEN the CLI's own checks (remote branch exists, push rejected) SHALL be the protection; the extension's per-repository lock covers one window only.
- WHEN the bundled CLI is older than a `gitflow` on `PATH` THEN the bundled one SHALL still be used unless `gitflow.cliPath` is set (predictable behavior over "newest wins").

---

## Requirement Traceability

| Requirement ID | Story | PR | Status | Tests (planned) |
| --- | --- | --- | --- | --- |
| JSON-01..10 | P1: Machine-readable CLI output | `feat/cli-json-output` | Verified | `test/json.bats`, `--json` cases in `start-work.bats`, `start-release.bats`, `start-hotfix.bats`, `finish.bats`, `sync.bats`, `tag.bats`, `cli.bats`, `e2e.bats` |
| STAT-01..07 | P1: Repository status command | `feat/cli-json-output` | Verified | `test/status.bats`, `help.bats`, `git.bats` (`git_operation_in_progress`), `e2e.bats` |
| HINT-01..02 | P2: Action availability hints | `feat/cli-json-output` | Verified | `test/status.bats` |
| CLIENT-01..09 | P1: TypeScript client | `feat/ts-client` | Verified | `packages/client/test/{errors,locate,bash,exec,version,client,smoke}.test.ts` (Windows bash resolution simulated; the `windows-latest` CI run is informative), `packages/client/test/{runtime,windows,paths}.test.ts` (Windows process tree, MSYS2 command line, signal exit codes and path normalization with injected platform; `bugfix/windows-client`) |
| WS-01..05 | P1: Workspace layout and release isolation | `feat/ts-client` | Verified | `test/self.bats`, `install.bats` (package tags, `make install` tree), `resolve.bats` (package tags), CI `packages` job (WS-03: `npm ci` leaves the tree clean through `.gitignore`) |
| EXT-01..13 | P1: VS Code / Cursor extension | `feat/vscode-extension` | Verified | `packages/vscode/test/unit/{paths,lock,statusStore,repositories,views,validation,messages,setupErrors,start,finish,output,statusBar,gitWatcher,settings}.test.ts`, `packages/vscode/test/integration/extension.test.ts` (extension host, `xvfb-run`, VS Code stable and 1.85.0), `packages/client/test/client.test.ts` (`onCommand`, EXT-07) |
| PKG-01..06 | P1: Extension packaging and publishing | `feat/extension-packaging` | Implemented (03/04: first workflow run pending) | `packages/vscode/test/unit/{packaging,bundledCli,settings,views}.test.ts`, `packages/vscode/scripts/check-vsix.mjs` (run by `npm run package`: contents allowlist, bundled CLI runs `--version`), `packages/vscode/test/integration/packaged.test.ts` (installed `.vsix`, no `gitflow` on `PATH`, executable bits removed), `test/publish-vscode.bats` (publish checks); workflow dry-run to do once the workflow is on the default branch |
| MCP-01..08 | P2: MCP server | `feat/mcp-server` | Verified (06: npm publish implemented, first workflow run pending; 08: Cursor snippet not tried in Cursor) | `packages/mcp/test/{roots,tools,options,bin,packaging}.test.ts` (`bin.test.ts`: the bundled server over stdio with the SDK client and the real CLI in a temporary repository), `packages/mcp/scripts/check-pack.mjs` (run by `npm run package -w packages/mcp`), `test/publish-mcp.bats` (publish checks), `packages/vscode/test/unit/mcp.test.ts`, `packages/vscode/test/integration/mcp.test.ts` (VS Code stable: provider, server started with the editor executable; 1.85.0: skipped), `packages/vscode/test/integration/packaged.test.ts` (installed `.vsix`: packaged server with the bundled CLI) |
| VERS-01..04 | P1: Independent versioning of packages | `feat/ts-client` (01–03), `feat/extension-packaging` (04) | 01–03 Verified, 04 Implemented | `test/self.bats`, `test/resolve.bats`, `packages/client/test/version.test.ts`, README "Releases" (VERS-02); `test/publish-vscode.bats` (04: `VERSION < minCliVersion` fails before publishing) |

IDs map to the acceptance criteria numbers of each story (e.g. `EXT-05` = extension, criterion 5). Edge cases are covered in `json.bats`, `status.bats` and the client/extension suites.

**Coverage:** 64 requirements, 64 mapped to tests, 0 unmapped; 60 verified, 4 implemented and waiting for the first run of their publish workflow (PKG-03, PKG-04, VERS-04, MCP-06), which needs CLI `0.4.0` on `main`, the package owners and the secrets.

---

## Open Questions (to confirm before Design is approved)

1. **Package names**: npm name for the MCP server (`@codibre/gitflow-toolkit-mcp`, used by `packages/mcp/package.json` since D5) and marketplace publisher/extension ID (`codibre.gitflow-toolkit`, used by `packages/vscode/package.json` since D3). Ownership of the `codibre` npm scope, VS Code Marketplace publisher and Open VSX namespace is **to verify**: nothing can be published until they exist and the `VSCE_PAT`/`OVSX_PAT`/`NPM_TOKEN` secrets are set (README "Releases"). The extension keeps `"private": true`: it only stops `npm publish` of the workspace package, and `vsce`/`ovsx` ignore it (checked with vsce 4.1.1).
2. **Status `gh.authenticated`**: `gh auth status` may contact the network; confirm it is acceptable in `status` or make it opt-in (`--gh`).
3. **MCP in Cursor**: whether Cursor implements `vscode.lm.registerMcpServerDefinitionProvider` is still unknown (not tried in Cursor during D5; the extension feature-detects it); fallback is the documented `.cursor/mcp.json`, also still to try in Cursor.
4. **Hotfixes for packages only**: a package-only fix on `main` goes through `gitflow start hotfix`, which also bumps the CLI patch version with no CLI change. Accept, or wait for the next release? (Design proposes: accept.)
5. **Required CI check**: should the new `packages` job become a required status check (AD-011 precedent)? Design proposes: required on `ubuntu-latest` once it has been green for one week.

---

## Success Criteria

- [ ] All JSON/STAT acceptance criteria covered by bats tests on Linux and macOS bash 3.2; `shellcheck` clean; existing 298 tests still pass unchanged.
- [ ] `npm test` passes for `client`, `vscode` and `mcp`; extension integration smoke suite green in CI under `xvfb-run`.
- [ ] A developer installs the extension from Open VSX in Cursor and runs start feat → finish without opening a terminal.
- [ ] An assistant connected to the MCP server answers "what will the next release version be?" with `gitflow_status` and opens a feature PR with `gitflow_finish` after user confirmation.
- [ ] Releasing the CLI (`gitflow start release` on this repository) bumps only `VERSION` after the root `package.json` lands.
