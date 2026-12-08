# IDE Integration Design

**Spec**: `.specs/features/ide-integration/spec.md`
**Status**: Implemented (D1–D5)

---

## Architecture Overview

The bash CLI keeps every rule of the flow. A new JSON mode turns each command into a function with a typed result; everything else is a thin layer that spawns the CLI and renders that result. No layer below the CLI talks to git or GitHub on its own, with one exception: the extension listens to the built-in Git extension's change events only as a *refresh signal*, never as a data source.

```mermaid
graph TD
    subgraph Editor["VS Code / Cursor (extension host)"]
        EXT[packages/vscode<br/>views, commands, status bar]
        REG[MCP definition provider]
    end
    subgraph AI["AI client (Copilot agent, Cursor, Claude Code)"]
        MCPC[MCP client]
    end
    MCP[packages/mcp<br/>stdio MCP server]
    CLIENT[packages/client<br/>locate CLI, spawn, parse JSON, typed errors]
    CLI[bin/gitflow --json<br/>single source of truth]
    GIT[(git / gh / adapters)]

    EXT --> CLIENT
    REG -. spawns .-> MCP
    MCPC -- stdio --> MCP
    MCP --> CLIENT
    CLIENT -- "spawn(bash, [gitflow, cmd, ..., --json])" --> CLI
    CLI --> GIT
    EXT -. "refresh signal only" .-> GITEXT[vscode.git API]
```

Delivery is five sequential pull requests, each `feat/<name>` from `develop`, rebase-merged into `develop`:

```mermaid
graph LR
    A[feat/cli-json-output] --> B[feat/ts-client] --> C[feat/vscode-extension] --> D[feat/extension-packaging] --> E[feat/mcp-server]
```

Flow of "Start release" from the extension:

```mermaid
sequenceDiagram
    participant U as User
    participant X as Extension
    participant C as Client
    participant G as gitflow (bash)
    U->>X: Gitflow: Start Release
    X->>C: status(repoRoot)
    C->>G: status --json
    G-->>C: {next.release: "1.5.0", next.majorRelease: "2.0.0", ...}
    X->>U: QuickPick (minor 1.5.0 / major 2.0.0 / explicit)
    U->>X: minor
    X->>U: Modal "Create and push release/1.5.0 to origin?"
    U->>X: Confirm
    X->>C: start(repoRoot, {type: "release"})
    C->>G: start release --json
    G-->>C: {ok: true, result: {branch: "release/1.5.0", version: "1.5.0", pushed: true}}
    C-->>X: StartResult
    X->>U: Notification + refresh views
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --- | --- | --- |
| Exit-code convention (0/1/2) | `lib/core.sh` | JSON `exitCode` mirrors it; client maps 2 → `GitflowUsageError` |
| `die`, `usage_error`, `warn`, `info` | `lib/core.sh` | Extended to record error/warnings into the JSON collector; no call site changes |
| Arg pre-scan before dispatch (`wants_help`) | `bin/gitflow` | Same pattern for `--json` (strip it before `cmd_<name>` sees `$@`) |
| Command autoload (AD-010) | `bin/gitflow` | `status` is a new file `lib/commands/status.sh`, no dispatcher change |
| `config_load`, `git_*`, `adapter_detect`, `resolve_current`, `resolve_next` | `lib/*.sh` | `status` composes them; the next-version values are by construction those `start` would use (STAT-07) |
| `git_assert_repo` operation markers | `lib/git.sh` | Extract the marker loop into `git_operation_in_progress` (prints the operation or nothing) and reuse it in `status` |
| `pr_open`, `pr_print_fallback`, `git_remote_web_url` | `lib/pr.sh`, `lib/git.sh` | Record `pullRequest`/`compareUrl` as JSON result fields where they already compute them |
| `finish_branch_version`, `start_assert_no_open_release`, `sync_target` | `lib/commands/*.sh` | Reused as predicates for HINT-01/02 (run in a guarded subshell) |
| Scenario builder, `gh` stub | `test/helpers/common.bash`, `test/helpers/gh-stub` | All new bats tests |
| CI matrix | `.github/workflows/ci.yml` | New `packages` job next to `check` |
| Release automation | `.github/workflows/release.yml` | Untouched; package publish workflows are separate and tag-triggered |

### Integration Points

| System | Integration Method |
| --- | --- |
| Toolkit's own version detection | `.gitflow-toolkit` with `version_adapter=text` (auto-detection in `adapter_scan_root` would otherwise die on `package.json` + `VERSION`) |
| VS Code built-in Git | `vscode.extensions.getExtension('vscode.git').exports.getAPI(1)` → `onDidOpenRepository`, `repository.state.onDidChange` (change signal only); fallback `FileSystemWatcher` on `gitDir`/`gitCommonDir` from `status` |
| VS Code language-model API | `vscode.lm.registerMcpServerDefinitionProvider` + `contributes.mcpServerDefinitionProviders` (runtime feature-detected; VS Code 1.101+; Cursor support to verify) |
| MCP clients | stdio transport from `@modelcontextprotocol/sdk` |
| Marketplaces | `@vscode/vsce` (VS Code Marketplace), `ovsx` (Open VSX), npm registry (MCP package) |

---

## Components

### PR 1 — `feat/cli-json-output`

#### lib/json.sh (new)

- **Purpose**: Pure-bash JSON encoding and the per-run result collector.
- **Location**: `lib/json.sh`
- **Interfaces**:
  - `json_str <text>` — prints a JSON string literal. Escapes `\` and `"` with parameter expansion, `\n \r \t \b \f` explicitly, any other byte < 0x20 as `\u00XX` (loop under `LC_ALL=C`); bytes ≥ 0x80 pass through (valid UTF-8 stays valid JSON) (JSON-05).
  - `json_bool <0|1|true|false>` (`1`/`true` → `true`), `json_null`, `json_num <int>`
  - `json_arr <json-value>...`, `json_obj <key> <json-value> [<key> <json-value>...]` — values are already-encoded JSON
  - `json_enabled` — true when JSON mode is active
  - `json_begin <command>` — creates `GF_JSON_DIR` (`mktemp -d`), `exec 3>&1 1>&2` (every existing `info`/git/gh line now goes to stderr; fd 3 is reserved for the document), installs `trap 'json_finish $?' EXIT`
  - `json_result_set <key> <json-value>` — appends `key<TAB>value` to `$GF_JSON_DIR/result`; last write wins per key, first-seen order kept
  - `json_finish <status>` — builds `{schemaVersion, command, ok, exitCode, result, warnings, error}` from the files, prints it on fd 3, removes `GF_JSON_DIR`, exits with `<status>`
- **Why files, not variables**: `die` and `warn` often run inside `$(...)` subshells (`resolve_next`, `tag_committed_version`); variables set there are lost, files are not. EXIT traps are reset in subshells, so only the top-level process emits the document (to verify under bash 3.2 with a dedicated test).
- **Dependencies**: `lib/core.sh`
- **Reuses**: nothing; replaces the need for `jq`

#### lib/core.sh (modify)

- `die`/`usage_error`: when `GF_JSON_DIR` is set, also write the message to `$GF_JSON_DIR/error` (overwrite) before exiting. Human stderr output stays identical (JSON-02, JSON-04). Version adapters are separate executables that print their own `gitflow: error:` line; `adapter_run` records the last one so the document carries it too.
- `warn`: when `GF_JSON_DIR` is set, also append the message to `$GF_JSON_DIR/warnings`.

#### bin/gitflow (modify)

- Pre-scan: `--help`/`-h` still wins (JSON-09). Otherwise, if `--json` is among the command's arguments, rebuild `$@` without it (`set --` loop, bash 3.2 safe, empty-array safe under `set -u`) and call `json_begin <cmd>` before dispatch. `--version` and `help` ignore JSON mode.
- `--json` is honoured for `status`, `start`, `finish`, `sync`, `tag`; `help` and `--version` ignore it and print plain text (keeps HELP-* untouched).

#### Commands (modify) — result fields

| Command | `json_result_set` calls | Where |
| --- | --- | --- |
| `start <work>` | `branch`, `type`, `base`, `pushed=false` | `start_work_branch` after `git_create_branch` |
| `start release\|hotfix` | `branch`, `type`, `base`, `version` (as soon as resolved), `commit` (after commit), `pushed` (after push; `false` before) | `start_versioned_branch` |
| `finish` | `base`, `head`, `pushed`, `mergeMethod` (`merge` for release/hotfix, `rebase` for work) | `finish_publish` |
| `sync` | `base` (target), `head`, `upToDate`, `mergeMethod=merge` | `cmd_sync` |
| `tag` | `tag`, `version`, `commit`, `created`, `pushed` | `cmd_tag` both branches |
| `pr_open` | `pullRequest` (`{url, state}` or `null`), `compareUrl` (string or `null`) | `pr_open`, `pr_print_fallback` |

`pr_open` runs `gh` with `NO_COLOR=1` and `GH_FORCE_TTY` unset in JSON mode (`pr_gh`); `pr_last_line` already strips noise; trailing CR stripped before encoding. `compareUrl` is set only by the fallback (no `gh`), `null` when `gh` handled the pull request.

#### lib/commands/status.sh (new)

- **Purpose**: Read-only report of the flow state (STAT-01..07, HINT-01..02).
- **Interfaces**: `cmd_status [--fetch]`; `help_status` in `lib/commands/help.sh`; `status` added to `help_overall`.
- **Logic**:
  1. `git rev-parse --is-inside-work-tree` else `die` (STAT-06); `config_load` (a malformed config is a hard error, as in every command).
  2. `--fetch` → `git_assert_remote` + `git_fetch`.
  3. Each field computed by `status_try <fn>`: runs `fn` in a subshell with `GF_JSON_DIR` unset, captures stdout as the value and the `gitflow: error:`/`gitflow: warning:` lines from stderr as warnings (each reported once); failure → field `null` (STAT-04). The subshell runs with `set -e` outside any `if`/`||` condition and reports its status in `STATUS_RC`: bash ignores `errexit` inside a function called from a condition, which would let the resolver continue after a failed `$(...)` (see L-003).
  4. `branchType` from the branch name: `feat|bugfix|chore|docs/<name>`, `release|hotfix/<semver>`, `GF_MAIN_BRANCH` → `main`, `GF_DEVELOP_BRANCH` → `develop`, else `other`; detached → `detached` (STAT-05).
  5. `next.release` = `resolve_next minor <remote>/<develop>`, `next.majorRelease` = `resolve_next major …`, `next.hotfix` = `resolve_next patch <remote>/<main>` (STAT-07).
  6. `gh.installed` = `command -v gh`; `gh.authenticated` = `gh auth status` exit code (open question 2 in spec).
  7. `actions` (HINT): predicates reuse command functions (`finish_branch_version`, branch-type match, `git status --porcelain`, `start_assert_no_open_release`, `sync_target` + `rev-list --count`), each wrapped by `status_try`; reason = captured error message.
- **Human output** (non-JSON): fixed-width `Label: value` lines, one per field group; `-` for null values; then an `Actions:` list (`available` or `unavailable: <reason>`). Warnings go to stderr.

### PR 2 — `feat/ts-client`

#### Repository layout additions

```
package.json                 # private, npm workspaces: ["packages/*"], dev tooling only
package-lock.json
.gitflow-toolkit             # version_adapter=text  (keeps VERSION as the toolkit's version file)
.gitignore                   # node_modules/, packages/*/dist/, packages/*/out/, *.vsix, packages/vscode/cli/
.gitattributes               # eol=lf for every file bash reads (Git for Windows checkouts)
tsconfig.base.json
eslint.config.mjs
packages/client/
  package.json               # "private": true, "gitflowToolkit": {"minCliVersion": "0.4.0"}
  src/{index,client,locate,bash,exec,version,errors,types}.ts
  test/{fixtures/fake-gitflow, *.test.ts}
test/self.bats               # the repo's own status resolves to the text adapter (WS-01)
```

#### packages/client — `GitflowClient`

- **Purpose**: Locate, version-check and run the CLI; return typed results (CLIENT-01..09).
- **Interfaces**:
  - `new GitflowClient(options: ClientOptions)`
  - `resolve(): Promise<ResolvedCli>` — memoized per options
  - `status(cwd: string, opts?: { fetch?: boolean } & CallOptions): Promise<StatusResult>`
  - `start(cwd: string, req: StartRequest, opts?: CallOptions): Promise<StartResult>`
  - `finish(cwd, opts?)`, `sync(cwd, opts?)`, `tag(cwd, opts?)`: `Promise<FinishResult | SyncResult | TagResult>`
  - `WORK_BRANCH_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]*$/` (CLIENT-09, UX only)
- **Modules**:
  - `locate.ts` — order: `cliPath` → `bundledCliPath` → `PATH` scan for a file named `gitflow` (CLIENT-01). Uses injected `fs`/`env` for tests.
  - `bash.ts` — POSIX: `bash` from `PATH`. Windows: `bashPath` → `<git dir>\..\bin\bash.exe` derived from `git.exe` on `PATH` (`cmd\git.exe` → `bin\bash.exe`) → `%ProgramFiles%\Git\bin\bash.exe`, `%LocalAppData%\Programs\Git\bin\bash.exe`; rejects anything under `%SystemRoot%\System32` (WSL launcher) (CLIENT-03). Exact Git for Windows layout to verify on a `windows-latest` runner.
  - `exec.ts` — `spawn(bash, [script, ...args, '--json'], { cwd, env: { ...env, GIT_TERMINAL_PROMPT: '0' }, windowsHide: true, detached (POSIX), argv0 + windowsVerbatimArguments (Windows), stdio: ['ignore', 'pipe', 'pipe'] })`, with its own timeout, abort and 16 MiB output limit (CLIENT-02/07/08). Collects stdout/stderr (UTF-8) even on non-zero exit. Not `execFile`: it passes only cwd, env, gid, shell, signal, uid, windowsHide and windowsVerbatimArguments on to `spawn` and drops `detached` and `argv0`. Process start and stop go through an injectable `ProcessRuntime` (platform, `spawn`, `kill`), so the Windows paths are unit-tested on every OS.
  - `windows.ts` — Windows specifics of running Git for Windows bash (see "Windows (Git for Windows bash)" below).
  - `paths.ts` — `toNativePath`, `realNativePath`, `canonicalPath`, `pathKey`: the path normalization shared by the client, the extension and the MCP server (see below).
  - `version.ts` — `bash script --version`, `X.Y.Z` compare against `minCliVersion` (CLIENT-06). Option `minCliVersion` overridable for development builds (see Risks: develop reports the previous version).
  - `errors.ts` — `GitflowError` (base) → `CliNotFoundError`, `BashNotFoundError`, `CliVersionError`, `CliProtocolError`, `CliTimeoutError`, `CliAbortedError`, `GitflowCommandError` → `GitflowUsageError`.
- **Dependencies**: Node ≥ 20 built-ins only (no runtime npm deps). Dev tooling (root): TypeScript 6.0 (typescript-eslint does not support 7 yet), typescript-eslint, vitest 5 (Node ≥ 22.12 to run the tests).
- **Process group**: on POSIX the CLI is started with `detached: true` (a `spawn` option; `execFile` would drop it), so a timeout or abort kills the whole group (`git`, `gh`) and the output pipes close at once.
- **Windows (Git for Windows bash)** — verified against the sources of the MSYS2 runtime (`winsup/cygwin/dcrt0.cc`, `glob.cc`, `pinfo.cc`) and of the Git for Windows `bin\bash.exe` wrapper (`git-wrapper.c`, which forwards the command line after the program name as is):
  - *Process tree*: `child.kill()` only terminates `bash.exe`, leaving the CLI, `git` and `gh` running. A timeout or abort runs `%SystemRoot%\System32\taskkill.exe /PID <pid> /T /F` (spawn, no shell, never from `PATH`); if it fails, `child.kill()`.
  - *Arguments*: Node.js quotes the command line for the MSVCRT rules, but the MSYS2 runtime parses it with its own: single quotes also quote, `* ? [ {` and a leading `~` are globbed, a leading `@` reads an argument file. The client builds the command line itself (`windowsVerbatimArguments`, `argv0` = the quoted bash path: libuv starts a verbatim command line with `argv0` as given, and Git's `bin\bash.exe` wrapper splits an unquoted `C:\Program Files\…` at the space): arguments without whitespace, quotes, glob characters, parentheses or a leading `~`/`@` are passed as is; the rest are double-quoted with `\` and `"` escaped, which the runtime reads back verbatim and protects from globbing (as git's `quote_arg_msys2`). A quoted argument over 4096 characters is rejected (`GitflowError`): the runtime's glob buffer would truncate it. Non-ASCII text is converted with the runtime's locale (`C.UTF-8` unless `LANG`/`LC_*` say otherwise).
  - *Signals*: the runtime exits with the wait status byte-swapped, so death by signal S shows up as exit code `S << 8` (SIGKILL = 2304). The client reads it back as `signal`, as on POSIX; any other exit code above 255 (an NTSTATUS) is reported as a terminated process.
  - *MSYS paths*: `pwd -P` under Git Bash prints an MSYS path: `/c/x`, or a mount with no drive letter such as `/tmp/x` (Git for Windows mounts `%TEMP%` there) or `/usr/x`, which no Windows program can read and the client cannot map. Every path the CLI prints therefore comes from git or from `git_physical_dir` (`lib/git.sh`: the MSYS builtin `pwd -W`, i.e. `C:/x`, falling back to `pwd -P` on Linux and macOS, whose output is unchanged); `status` uses it for `gitCommonDir`. The client maps only the drive form `/c/x` and leaves any other POSIX path unchanged rather than guess (`realNativePath` refuses it). The fake CLIs of the tests print their working directory the same way.
  - *Paths*: the CLI prints `repoRoot`/`gitDir` as `C:/Users/name/...` (git), while Node.js may give the 8.3 form `C:\Users\NAME~1\...` and the editor `c:\Users\name\...`. On Windows `status()` returns these fields through `canonicalPath`: `realpathSync.native` (short names expanded, symlinks resolved), backslashes, upper-case drive letter, native spelling when the path does not exist; POSIX results are unchanged. The extension compares paths with `pathKey` (case-folded on Windows) and passes editor paths through `canonicalPath`; the MCP server resolves `--root` and `repository` with `realNativePath`, so roots and results share one form.
- **Reuses**: the JSON contract of PR 1.

### PR 3 — `feat/vscode-extension`

```
packages/vscode/
  package.json               # contributes, engines.vscode, gitflowToolkit.minCliVersion
  esbuild.mjs                # bundle src/extension.ts → dist/extension.js (cjs, external: vscode)
  src/extension.ts           # activate/deactivate: wiring only
  src/repositories.ts        # RepositoryRegistry: folders → distinct repoRoot
  src/statusStore.ts         # cached StatusResult per repo, refresh(), onDidChange
  src/gitWatcher.ts          # vscode.git events / FileSystemWatcher fallback → debounced refresh
  src/views/statusTree.ts    # TreeDataProvider for "Status"
  src/views/actionsTree.ts   # TreeDataProvider for "Actions"
  src/statusBar.ts
  src/commands/*.ts          # one handler per command
  src/ports.ts               # Prompter, Notifier, Opener interfaces (wrap vscode.window/env)
  src/lock.ts                # per-repository mutex for mutating commands
  test/unit/*.test.ts        # vitest, no vscode import
  test/integration/*.test.ts # @vscode/test-electron (mocha inside the extension host)
```

- **RepositoryRegistry** (EXT-10): for each workspace folder call `status` (cheap, local) to get `repoRoot`; dedupe; re-run on `onDidChangeWorkspaceFolders`. Folders outside a repo are ignored.
- **StatusStore** (EXT-09): `refresh(repo)` debounced 300 ms, coalesces concurrent calls; `gitflow.statusFetch` adds `fetch: true`.
- **GitWatcher** (EXT-09): prefer the built-in Git API; if unavailable (disabled, or not exposed in the host — to verify for Cursor), watch `HEAD`, `index`, `refs/**`, `packed-refs`, `FETCH_HEAD` under `gitDir`/`gitCommonDir` with `RelativePattern`.
- **Commands** (EXT-02..06, 11): each handler = `(deps) => async (target?) => …`; deps are ports + client + store + lock, so unit tests drive them with fakes. Confirmation (EXT-05) through `Prompter.confirm(message)` → `showWarningMessage(message, { modal: true }, 'Push')`.
- **Actions tree** (EXT-01): items from a static list; `available`/`reason` from `status.actions` (HINT) when present, otherwise always enabled.
- **Status bar** (EXT-08): `$(git-branch) <branchType> · <version.current>`; repository = owner of the active editor's document, else the single repository, else hidden.
- **Settings** (EXT-13): `gitflow.cliPath`, `gitflow.bashPath`, `gitflow.statusFetch`, `gitflow.timeoutSeconds` (default 120 for mutating, 30 for status).
- **Activation**: `onStartupFinished` (status bar must show without opening the view) plus implicit command/view activation.
- **Engine**: `engines.vscode` `^1.85.0` with `@types/vscode` `~1.85.0` (kept in step so `vsce` accepts them); the extension host suite runs on 1.85.0 and stable, and Cursor's VS Code base (1.105 and later) is above it. Newer APIs (MCP, PR 5) are feature-detected at runtime.
- **Bundle**: `tsconfig` uses `module: Preserve` / `moduleResolution: Bundler` because esbuild bundles the ESM client into one CommonJS `dist/extension.js` (target Node 18, the runtime of VS Code 1.85).
- **Logging**: the client's `onCommand` observer feeds the output channel, so the extension logs stderr and warnings of successful runs too.

### PR 4 — `feat/extension-packaging`

- `packages/vscode/scripts/copy-cli.mjs` — copies `bin lib adapters VERSION LICENSE` from the repo root into `packages/vscode/cli/` (gitignored), the same list `make install` uses; refuses files with CRLF endings (bash cannot run them) and sets `0755` on `bin/gitflow` and the adapters. It runs in `vscode:prepublish` (after building the client and the extension), so every `vsce package`/`vsce publish` bundles the CLI of the checkout.
- `src/bundledCli.ts` — resolves `<extensionPath>/cli/bin/gitflow` (undefined when the extension runs from source without a copy); on non-Windows `chmod` adds `0755` to `bin/gitflow` and every file of `adapters/` except the `*.js` helpers when not executable, logging what it changed or could not change (PKG-02). VS Code's installer keeps the mode recorded by `vsce` (verified on Linux with 1.85.0 and stable); the chmod covers other installers. `cliSource` tells `setting`/`bundled`/`path` apart for the Status view (`gitflow CLI: X.Y.Z (bundled)`, tooltip = path).
- `files` allowlist in `package.json` (no `.vscodeignore`): `dist/extension.js`, `cli/**`, `media/**`, `README.md`, `CHANGELOG.md`, `LICENSE` (PKG-06; source maps stay out). Packaging with `vsce package --no-dependencies` because esbuild already bundled everything. `vsce` stores `README.md`/`CHANGELOG.md` as `readme.md`/`changelog.md` and `LICENSE` as `LICENSE.txt`.
- `scripts/check-vsix.mjs` (run by `npm run package`): required entries, forbidden ones (`node_modules`, `src`, `test`, `*.ts`, `*.map`), and the bundled CLI extracted to a temp dir runs `--version` and reports the checkout's `VERSION`; `--min-cli` also enforces `minCliVersion`.
- `packages/vscode/README.md`, `CHANGELOG.md`, `LICENSE` (copy of the root one; a unit test keeps them equal), `media/icon.png` (256×256, rendered from `media/gitflow.svg` by the dependency-free `scripts/render-icon.mjs`; `--check` is a unit test).
- `.github/workflows/publish-vscode.yml` (PKG-03/04, VERS-04):
  - `on: push: tags: ['vscode-v*']` and `workflow_dispatch` with a `publish` input (unchecked = dry run: build and upload the `.vsix` only).
  - job `build`: `scripts/verify-package-release.sh vscode` (moved from `packages/vscode/scripts/verify-release.sh` and shared with the MCP workflow in PR 5; tag `vscode-vX.Y.Z` == `packages/vscode/package.json` version; `git merge-base --is-ancestor "$GITHUB_SHA" origin/main`; `VERSION` ≥ `minCliVersion` through `lib/semver.sh`; a dry run only warns about the CLI version; tested by `test/publish-vscode.bats`); `npm ci`; build + `npm run check`; `npm run package -w packages/vscode` → upload the `.vsix` artifact. Verify and package share one job (one checkout and `npm ci`); the `.vsix` is still built once.
  - job `publish` (only for a tag push or `publish: true` on a tag; GitHub Environment `marketplaces`, holds secrets; `contents: write`): GitHub release `vscode-vX.Y.Z` with the `.vsix` (`--latest=false`, so the CLI release stays the latest), `vsce publish --packagePath <vsix> --skip-duplicate` with `VSCE_PAT`, then `ovsx publish <vsix> --skip-duplicate` with `OVSX_PAT` even if the Marketplace step failed. `vsce` and `ovsx` are dev dependencies of `packages/vscode`, pinned by `package-lock.json`. A missing secret fails its step naming it.
  - Secrets are documented (README "Releases"), not created: `VSCE_PAT` (Azure DevOps PAT with Marketplace *Manage* scope for the publisher), `OVSX_PAT` (Open VSX access token for the namespace).

### PR 5 — `feat/mcp-server`

```
packages/mcp/
  package.json               # @codibre/gitflow-toolkit-mcp, bin: gitflow-toolkit-mcp, gitflowToolkit.minCliVersion
  esbuild.mjs                # src/bin.ts → dist/bin.cjs (CJS, shebang, everything bundled)
  src/server.ts              # createServer({ gitflow, roots, version }) → McpServer with 5 tools
  src/tools.ts               # tool definitions: schema, annotations, handler
  src/summaries.ts           # one-line text per result
  src/roots.ts               # repository resolution inside roots (MCP-04)
  src/options.ts             # argv (--root, --cli, --bash), GITFLOW_CLI, bundled CLI lookup
  src/bin.ts                 # entry point: StdioServerTransport, logs on stderr
  scripts/check-pack.mjs     # npm tarball allowlist; server and bundled CLI run
  test/*.test.ts
```

- **SDK usage** (verified against `@modelcontextprotocol/sdk` 1.32.2, pinned exactly, with `zod` 4.6.7): `new McpServer({ name, version })` from `@modelcontextprotocol/sdk/server/mcp.js`; `server.registerTool(name, { title, description, inputSchema, outputSchema?, annotations }, handler)` where `inputSchema` is a zod raw shape and the handler receives `(args, extra)` (`extra.signal` aborts on cancellation); `server.tool(...)` is deprecated. `StdioServerTransport` from `.../server/stdio.js`; tests use `InMemoryTransport.createLinkedPair()` from `.../inMemory.js` with `Client` from `.../client/index.js`, and `StdioClientTransport` from `.../client/stdio.js` for the spawned process. In this version a failed input validation comes back as a tool result with `isError: true` (not a protocol error), and a handler that throws is also turned into an `isError` result. No `outputSchema` is declared: the structured content is the CLI `result`, whose schema the CLI owns.
- **Tools** (MCP-01..05):

| Tool | Input | Annotations |
| --- | --- | --- |
| `gitflow_status` | `repository?`, `fetch?` | `readOnlyHint: true`, `openWorldHint: false` (true only if `fetch`) |
| `gitflow_start` | `type`, `name?`, `major?`, `version?`, `repository?` | `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: false`, `openWorldHint: true` |
| `gitflow_finish` | `repository?` | `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: true`, `openWorldHint: true` |
| `gitflow_sync` | `repository?` | same as finish |
| `gitflow_tag` | `repository?` | same as finish |

  `destructiveHint: true` is deliberately conservative: pushes and pull requests are visible to others and not undoable from the tool, so hosts that honour the hint ask the user first. Annotations are hints; the server does not implement its own confirmation.
- **Result**: `structuredContent` = CLI `result`; `content` = one text line (e.g. "Created release/1.5.0 (1.5.0) and pushed to origin."); CLI failure → `isError: true` with message and exit code (MCP-05).
- **Packaging** (as built): esbuild bundles `src/bin.ts`, the private client, `@modelcontextprotocol/sdk` and `zod` into one CommonJS `dist/bin.cjs` (shebang `#!/usr/bin/env node`, about 1.6 MB, 300 KB packed); the SDK and zod are dev dependencies, so the package has no runtime dependencies and `npx` installs one package. Like the extension (AD-016), `npm pack` copies the CLI of the commit into `cli/` (`copy-cli.mjs`; npm keeps the executable bits), and the server resolves `--cli` → `GITFLOW_CLI` → bundled `cli/bin/gitflow` → `PATH` (MCP-06, AD-017). This replaces the earlier plan of a package without the CLI: `npx -y @codibre/gitflow-toolkit-mcp` then works with only `git` and `bash`, and the publish workflow can enforce `minCliVersion` as for the extension. The bin is `gitflow-toolkit-mcp` (named after the package, the one `npx` picks). `--version` and `minCliVersion` come from `package.json` through esbuild `define`. `npm run package -w packages/mcp` = `npm pack` (its `prepack` builds the client and the bundle, then copies the CLI) + `check-pack.mjs`.
- **Publishing** (as built): `.github/workflows/publish-mcp.yml` on `mcp-v*` tags (and `workflow_dispatch` dry runs), job `build` = `scripts/verify-package-release.sh mcp` (the extension's checks, shared) + `npm ci` + build/check + `npm run package -w packages/mcp` + `npm publish <tarball> --dry-run` + artifact; job `publish` (Environment `npm`, `id-token: write`) runs `npm publish <tarball> --access public --provenance` with `NPM_TOKEN` and attaches the tarball to a GitHub release `mcp-vX.Y.Z` (`--latest=false`). npm trusted publishing (OIDC, no token) is a later option once the package exists.
- **VS Code registration** (MCP-07): `packages/vscode/src/mcp.ts`, called from `activate`; it registers only when `vscode.lm.registerMcpServerDefinitionProvider` and `vscode.McpStdioServerDefinition` are functions (both added in VS Code 1.101: absent from `@types/vscode` 1.100.0, present in 1.101.0), otherwise it logs one line. `engines.vscode` stays `^1.85.0`:
  - `contributes.mcpServerDefinitionProviders: [{ "id": "gitflow-toolkit.mcp", "label": "Gitflow" }]`
  - provider returns one `new vscode.McpStdioServerDefinition(label, command, args, env, version)` with `command = process.execPath`, `env.ELECTRON_RUN_AS_NODE = "1"`, `args = [<extensionPath>/dist/mcp.js, '--cli', <gitflow.cliPath or bundled cli>, ['--bash', <gitflow.bashPath>], '--root', <repo>...]`, `version` = extension version; no server while the workspace has no repository; fires its change event when repositories or `gitflow.cliPath`/`gitflow.bashPath` change. `dist/mcp.js` is the MCP package's bundle, built by `packages/mcp/esbuild.mjs --outfile` from the extension's `esbuild.mjs`, and listed in `files`/`check-vsix.mjs`.
  - Running the bundled server with the editor's own executable avoids requiring Node on the user's machine; verified in VS Code 1.149.0 (extension host test and installed `.vsix`). No `node` fallback was needed. Cursor is still to verify.
  - `@types/vscode` stays at the `engines.vscode` minimum (`~1.85.0`), so `mcp.ts` declares the few MCP API types it uses itself (mirroring `@types/vscode` 1.101) and reaches the API only through the runtime check; no ambient `.d.ts` shim.
- **Docs**: `packages/mcp/README.md` with:
  - Cursor: `.cursor/mcp.json` → `{ "mcpServers": { "gitflow": { "command": "npx", "args": ["-y", "@codibre/gitflow-toolkit-mcp"] } } }`
  - Claude Code: `claude mcp add gitflow -- npx -y @codibre/gitflow-toolkit-mcp`, or a project `.mcp.json` with the same `mcpServers` shape
  - VS Code: automatic through the extension, or `.vscode/mcp.json` (`servers` key, `type: "stdio"`; checked against the VS Code docs, which now also accept a workspace `.mcp.json` with `mcpServers`). Claude Code syntax checked against its docs; the Cursor snippet follows Cursor's `mcpServers` format and is still to try in Cursor.

---

## Data Models

### JSON envelope (schema version 1)

```typescript
interface GitflowEnvelope<R> {
  schemaVersion: 1
  command: 'status' | 'start' | 'finish' | 'sync' | 'tag'
  ok: boolean
  exitCode: 0 | 1 | 2
  result: R | Partial<R>          // always an object; partial on failure (JSON-04)
  warnings: string[]
  error: { message: string } | null
}
```

Compatibility rule: within `schemaVersion: 1` fields may be **added**, never removed or retyped. Clients ignore unknown fields. A breaking change bumps `schemaVersion`; clients reject unknown versions with `CliProtocolError`.

### Results

```typescript
type BranchType = 'feat' | 'bugfix' | 'chore' | 'docs' | 'release' | 'hotfix' | 'main' | 'develop' | 'other' | 'detached'

interface ActionHint { available: boolean; reason: string | null }

interface StatusResult {
  cliVersion: string
  repoRoot: string
  gitDir: string
  gitCommonDir: string
  branch: string | null
  branchType: BranchType
  operation: 'rebase' | 'merge' | 'cherry-pick' | 'revert' | 'bisect' | null
  clean: boolean
  config: { mainBranch: string; developBranch: string; remote: string; tagPrefix: string }
  version: { current: string; file: string; adapter: 'node' | 'python' | 'text' } | null
  openRelease: string | null
  openHotfixes: string[]
  next: { release: string | null; majorRelease: string | null; hotfix: string | null }
  remote: { name: string; url: string | null; webUrl: string | null } | null
  gh: { installed: boolean; authenticated: boolean }
  actions?: Record<'startWork' | 'startRelease' | 'startHotfix' | 'finish' | 'sync' | 'tag', ActionHint>
}

interface PullRequestRef { url: string; state: 'created' | 'existing' }

interface StartResult  { branch: string; type: Exclude<BranchType, 'main' | 'develop' | 'other' | 'detached'>; base: string; pushed: boolean; version?: string; commit?: string }
interface FinishResult { base: string; head: string; pushed: boolean; pullRequest: PullRequestRef | null; compareUrl: string | null; mergeMethod: 'merge' | 'rebase' }
interface SyncResult   { base: string; head: string; upToDate: boolean; pullRequest: PullRequestRef | null; compareUrl: string | null; mergeMethod: 'merge' }
interface TagResult    { tag: string; version: string; commit: string; created: boolean; pushed: boolean }

type StartRequest =
  | { type: 'feat' | 'bugfix' | 'chore' | 'docs'; name: string }
  | { type: 'release'; bump?: 'minor' | 'major'; version?: string }
  | { type: 'hotfix' }
```

Example (`gitflow finish --json` without `gh`):

```json
{"schemaVersion":1,"command":"finish","ok":true,"exitCode":0,"result":{"base":"main","head":"release/1.5.0","pushed":true,"mergeMethod":"merge","pullRequest":null,"compareUrl":"https://github.com/o/r/compare/main...release/1.5.0?expand=1"},"warnings":["gh is not authenticated; run 'gh auth login' to open pull requests automatically"],"error":null}
```

### Package metadata

```jsonc
// packages/<pkg>/package.json (excerpt)
{
  "version": "0.1.0",                       // independent of VERSION
  "gitflowToolkit": { "minCliVersion": "0.4.0" }
}
```

---

## Versioning and Release (decision to record as AD-015)

| Artifact | Version source | Tag | Bumped by | Published by |
| --- | --- | --- | --- | --- |
| CLI | `VERSION` | `vX.Y.Z` | `gitflow start release\|hotfix` (text adapter, forced by `.gitflow-toolkit`) | `release.yml` → `gitflow tag` + `gitflow sync` (unchanged) |
| Extension | `packages/vscode/package.json` | `vscode-vX.Y.Z` | its own `chore/…` or `feat/…` PR into `develop` | maintainer pushes the tag on `main` → `publish-vscode.yml` |
| MCP server | `packages/mcp/package.json` | `mcp-vX.Y.Z` | same | maintainer pushes the tag on `main` → `publish-mcp.yml` |
| Client | `packages/client/package.json` | none (private, bundled) | with the consumer that needs the change | not published |

- **Flow interaction**: package changes reach `main` only through a CLI `release/*` (or `hotfix/*`) branch, like everything else, so the publish workflows require the tagged commit to be on `main`. Release branches bump only `VERSION`; a release that carries only package changes still bumps the CLI minor (accepted: the CLI tag marks the repository state). A package-only urgent fix goes through `gitflow start hotfix` (CLI patch bump with no CLI change) — spec open question 4.
- **Tags do not collide**: the CLI tag resolver requires `<tag_prefix>X.Y.Z` to be valid semver after stripping the prefix, so `vscode-v1.0.0` (prefix `v` → `scode-v1.0.0`) and `mcp-v1.0.0` are ignored; `install.sh` filters tags with an exact `v[0-9]+.[0-9]+.[0-9]+` pattern. Both get a regression test (WS-05).
- **Why the package tags are pushed by a maintainer**: tags created by `release.yml` with `GITHUB_TOKEN` do not start other workflows (documented GitHub Actions behavior), and a human gate before a marketplace publish is desirable. Alternative kept open: a `workflow_dispatch` input on the publish workflows.
- **Minimum CLI**: each package declares `gitflowToolkit.minCliVersion`; the client enforces it at runtime; the extension bundles the CLI of its tagged commit and the publish job fails if that `VERSION` is lower (VERS-04). The first packages require `0.4.0` (the release that ships PR 1).
- **CI**: `ci.yml` gains a `packages` job (ubuntu required once stable; `windows-latest` for client tests, informative — AD-011 precedent); `release.yml` keeps its `paths: [VERSION]` trigger, so package version bumps never tag the CLI.

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| CLI precondition fails in JSON mode | `die` records the message, EXIT trap emits `ok: false`, exit code preserved | Extension shows the CLI message + "Show Output"; MCP returns `isError` |
| `die` inside a `$(...)` subshell | Message written to `$GF_JSON_DIR/error`; top-level EXIT trap reads it | Same message as human mode |
| Non-JSON / empty stdout | `CliProtocolError` with stdout/stderr excerpt | "Gitflow CLI returned an unexpected response" + Show Output |
| CLI not found / bash missing (Windows) | `CliNotFoundError` / `BashNotFoundError`, reported once per session | Notification with install link and the setting to change |
| CLI older than `minCliVersion` | `CliVersionError` | Notification "requires gitflow ≥ X, found Y" with update instructions |
| git waits for credentials | `GIT_TERMINAL_PROMPT=0` makes git fail fast; timeout as a backstop | Error message from git in the output channel |
| Push succeeded, PR creation failed | CLI semantics unchanged (exit 1); partial `result.pushed: true` | Notification says the branch was pushed but the PR was not opened |
| Concurrent mutating command in the same window | Per-repository lock rejects the second one | "A gitflow command is already running for <repo>" |
| MCP `repository` outside roots | Tool error result, CLI not spawned | Assistant sees the allowed roots |
| MCP provider API absent (older VS Code, maybe Cursor) | Registration skipped, logged once | Docs show manual registration |

---

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| JSON stdout isolation | `exec 3>&1 1>&2` at JSON start; document printed on fd 3 | Guarantees nothing else reaches stdout (git, gh, `info`) without touching every call site |
| JSON collector | Temp files under `GF_JSON_DIR`, emitted by the EXIT trap | Survives subshells; one emission point for success and failure |
| `status` network use | Local refs by default, `--fetch` opt-in | Status is polled by the IDE on every git change; fetching would be slow and could prompt for credentials |
| Package manager | **npm workspaces** | npm ships with Node (already in CI via `setup-node`), so contributors need no extra tool; `vsce`/`ovsx` target npm, and `vsce`'s dependency listing has had pnpm issues (avoided anyway via `--no-dependencies`, but one less moving part); the workspace has three packages, so pnpm's speed/disk gains are marginal. The Bamaq workspace convention (pnpm) does not apply to this public codibre repository. |
| Toolkit version detection | `.gitflow-toolkit` → `version_adapter=text` | `adapter_scan_root` dies when `package.json` and `VERSION` both exist; explicit config is the documented fix (ADAPT-04). Root `package.json` has no `version` field and `"private": true` |
| Invoking the CLI | Always `bash <script>` via `spawn` (no shell) | No shell interpolation; independent of the executable bit and of `#!/usr/bin/env bash` resolution; same code path on Windows (Git Bash) |
| Extension tests | vitest for logic behind ports + a small `@vscode/test-electron` smoke suite under `xvfb-run` | Ports keep most tests fast and editor-free; the smoke suite catches manifest/contribution errors mocks cannot |
| Bundler | esbuild (extension → CJS, `vscode` external; MCP bin → ESM/CJS single file) | Standard for VS Code extensions; enables `vsce --no-dependencies` |
| Client distribution | Private workspace package, bundled into consumers | No third-party consumers yet; avoids a third publish pipeline |
| MCP package contents | Server bundled with its dependencies, plus a copy of the CLI of its commit (no `gitflow` bin) | `npx` works with only git and bash, as the extension does (AD-016/AD-017); AD-003 still holds for the CLI itself |
| Annotations | Conservative `destructiveHint: true` for every pushing tool | Hosts confirm before effects visible to others |

---

## Risks

| Risk | Impact | Mitigation | Status |
| --- | --- | --- | --- |
| Windows bash resolution (Git for Windows layout, WSL `bash.exe` shadowing, path translation of `C:\…` script paths, CRLF checkouts of `bin/`/`lib/`) | Extension unusable on Windows | `bashPath` setting; explicit WSL exclusion; `.gitattributes` `eol=lf` for shell files in the bundled copy; `windows-latest` client tests against the real CLI | To verify |
| Windows process and argument semantics of Git for Windows bash (children left running after a timeout, arguments re-parsed by the MSYS2 runtime, signals as exit codes, `C:/…`, `/c/…` and 8.3 paths) | Commands keep running after a timeout; branch names or messages altered; repositories not matched to workspace folders | `taskkill /T /F`; MSYS2-aware command line built by the client; exit code decoding; shared path normalization (see "Windows (Git for Windows bash)"); unit tests with injected platform and a model of the runtime's parser; real-process tests in the `windows-latest` job | Mitigated (first `windows-latest` run of the fix to confirm; the job stays informative until the extension and MCP suites have passed there) |
| Executable bit lost when the `.vsix` is installed | Adapters fail (`adapters/<name>` is executed directly by `adapter_run`) | `chmod` on activation; packaging test; installed-package host test removes the bits and checks activation restores them | Mitigated (VS Code's installer keeps the mode on Linux; Cursor/Open VSX installs and macOS to verify) |
| Cursor support for `vscode.lm.registerMcpServerDefinitionProvider` | No automatic MCP registration in Cursor | Runtime feature detection (skips and logs); documented `.cursor/mcp.json` | To verify (not tried in Cursor during D5) |
| `ELECTRON_RUN_AS_NODE` + `process.execPath` to run the bundled MCP server | Server fails to start | Extension host test starts the defined server and calls `gitflow_status` | Mitigated (VS Code 1.149.0, also from the installed `.vsix`; Cursor to verify) |
| Minimum VS Code engine vs Cursor's VS Code base | Extension not installable in Cursor | `engines.vscode` `^1.85.0`, host suite on 1.85.0 and stable; Cursor builds report VS Code 1.105+ | Mitigated (D3) |
| Marketplace publisher / Open VSX namespace / npm scope ownership | Cannot publish under the intended IDs | Confirm owners before PR 4; secrets stored in a protected GitHub Environment | Open (organizational) |
| `develop` reports the previous CLI version (e.g. 0.3.0) while already containing PR 1 | Client version check fails in development and CI | `minCliVersion` override option in tests/dev; packages only published from `main` after 0.4.0 | Mitigated by design |
| Exact `@modelcontextprotocol/sdk` API (`registerTool`, structured output, in-memory transport) | Rework in PR 5 | Pinned 1.32.2 exactly; API checked in its typings (see SDK usage) | Mitigated |
| `vsce` rejecting `@types/vscode` newer than `engines.vscode` | Packaging fails | `@types/vscode` kept at `~1.85.0`; local MCP types in `mcp.ts` | Mitigated |
| JSON escaping of raw bytes ≥ 0x80 that are not valid UTF-8 (e.g. Latin-1 branch names are impossible, but commit messages or remote URLs could be) | Client JSON parse error | Fields come from refs/URLs (ASCII in practice); test with UTF-8; document | Accepted |
| Bash 3.2 subtleties (EXIT trap in subshells, `set -u` with empty arrays, `exec` fd juggling) | macOS-only JSON failures | bats on macOS `/bin/bash` (informative per AD-011; confirm green before release) | Mitigated by tests |

---

## Decisions to record in STATE.md (proposed)

- **AD-013**: CLI JSON contract (`--json`, envelope, `schemaVersion` additive rule, stdout isolation).
- **AD-014**: npm workspaces under `packages/`; `.gitflow-toolkit` pins the toolkit's own adapter to `text`.
- **AD-015**: Independent package versioning and prefixed tags (table above).
- **AD-016**: The extension bundles the CLI of its own commit; PATH is the fallback.
- **AD-017**: The MCP server is published to npm bundled with its dependencies and the CLI of its commit, without a `gitflow` command (AD-003 still holds for the CLI). Revised during D5: the first plan shipped it without the CLI.
