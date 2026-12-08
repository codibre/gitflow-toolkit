# Testing

Derived from the approved cli-core design (testing strategy section).

## Tools

- `bats-core` 1.10+ — all tests (`test/*.bats`)
- `shellcheck` 0.9+ — every shell file (`bin/gitflow`, `install.sh`, `scripts/*.sh`, `lib/**/*.sh`, `adapters/node`, `adapters/text`, `test/helpers/*.bash`, `test/helpers/gh-stub`)
- Adapter runtimes for adapter tests: Node.js LTS, Python 3.11+
- `python3` also parses the `--json` output in tests (`json_value` / `json_text` in `test/helpers/common.bash`); the CLI itself never needs it
- `vitest` — TypeScript packages (`packages/*/test/*.test.ts`), with `eslint` (typescript-eslint) and `tsc` type-checking; Node.js 22.12+ for the tooling (the client itself targets Node.js 20+)

## Test Types

| Type | What | How |
| --- | --- | --- |
| unit | Pure functions (`semver`, `config` parsing) and standalone adapters | Source the lib or exec the adapter; fixtures compared with `cmp` |
| integration | `lib/git.sh`, `lib/resolve.sh`, `lib/pr.sh` and each command | Fresh scenario per test in `$BATS_TEST_TMPDIR`: bare repo as remote + clone with `main`/`develop`; `gh` stub on `PATH` |
| e2e | Full release cycle through `bin/gitflow` | Same scenario builder, multiple commands in sequence |
| unit (packages) | TypeScript modules of `packages/*` | vitest; the CLI is replaced by a fake script (`packages/client/test/fixtures/fake-gitflow`) that records argv, cwd and environment and prints canned JSON, exit codes, signals and delays (a delay runs in a child process that writes a marker, so the kill tests prove the CLI's children are stopped); file system and platform are injected (`Host`) to simulate Windows; process start/stop through a fake `ProcessRuntime` (Windows `taskkill`, verbatim command line, signal exit codes), the Windows command line checked against a model of the MSYS2 runtime's parser (`packages/client/test/msys.ts`), path normalization with injected platform and `realpath` |
| integration (packages) | `packages/client` against the real `bin/gitflow` | vitest smoke test in a temporary bare remote + clone per test, with an isolated git config and an unauthenticated `gh`. On `windows-latest` the real-process tests (`exec.test.ts`, `smoke.test.ts`) are the check of the Windows code paths: Git Bash, process tree kill, verbatim arguments, paths |
| unit (extension) | `packages/vscode/src` logic: registry, store, lock, view models, status bar, git watcher, command handlers, messages, settings | vitest under `packages/vscode/test/unit`; no `vscode` import: handlers take ports (prompts, notifications, progress, opener) and a fake `GitflowApi` |
| packaging (extension) | The `.vsix` and the bundled CLI | `scripts/check-vsix.mjs`, run by `npm run package`: required and forbidden entries, the bundled CLI extracted to a temp dir runs `--version` and reports the checkout's `VERSION`. Unit tests (`packaging.test.ts`) run `copy-cli.mjs` and `render-icon.mjs --check` as child processes |
| ext-integration (installed package) | The packaged extension installed by VS Code | `npm run test:package -w packages/vscode` (after `npm run package`): `test/integration/runPackaged.ts` installs the `.vsix` with VS Code's `--install-extension`, removes the executable bits of the bundled CLI and every `PATH` directory holding a `gitflow`, then runs `packaged.test.ts` in the installed copy against a real repository; needs a display like ext-integration |
| unit (MCP server) | `packages/mcp/src`: root resolution, tool schemas, annotations and handlers, argument parsing | vitest; tools through the SDK's `InMemoryTransport` with a `Client` and a fake `GitflowApi` (no CLI) |
| integration (MCP server) | The bundled `dist/bin.cjs` over stdio | `packages/mcp/test/bin.test.ts`: the SDK `StdioClientTransport` spawns the rebuilt bundle with a copy of this checkout's CLI in a temporary repository (isolated git config, unauthenticated `gh`); a raw child process checks that stdout carries only protocol messages |
| packaging (MCP server) | The npm tarball | `npm run package -w packages/mcp` = `npm pack` + `scripts/check-pack.mjs`: allowlist, no runtime dependencies, executable bits, the server prints its version and the bundled CLI reports the checkout's `VERSION` |
| ext-integration | VS Code extension in the editor host | `@vscode/test-electron` downloads VS Code into `packages/vscode/.vscode-test/` and opens a two-folder workspace with `gitflow.cliPath` set to `packages/vscode/test/fixtures/fake-gitflow`; `test/integration/extension.test.ts` runs inside the host through a small runner (no mocha) and replaces prompts through the object `activate` returns. Linux needs a display: `xvfb-run -a` (CI: VS Code stable and `VSCODE_TEST_VERSION=1.85.0`) |

## Test Coverage Matrix

| Code layer | Required test type |
| --- | --- |
| `lib/semver.sh`, `lib/config.sh` | unit |
| `adapters/*` | unit |
| `lib/core.sh`, `bin/gitflow` dispatch | integration (through the CLI) |
| `lib/git.sh`, `lib/adapter.sh`, `lib/resolve.sh`, `lib/pr.sh` | integration |
| `lib/commands/*` | integration |
| Full cycle | e2e |
| `packages/*/src` | unit (packages) |
| `packages/client` process execution | unit (packages) + integration (packages) |
| `packages/vscode/src` (except `extension.ts`, `vscodePorts.ts`, `views/treeProvider.ts`) | unit (extension) |
| `packages/vscode/src/extension.ts`, `vscodePorts.ts`, `views/treeProvider.ts` (vscode adapters) | ext-integration |
| VS Code extension contributions | ext-integration |
| `packages/vscode/scripts/*.mjs`, `.vsix` contents, bundled CLI | packaging (extension) + ext-integration (installed package) |
| `packages/mcp/src` | unit (MCP server) |
| `packages/mcp/src/bin.ts`, `dist/bin.cjs` | integration (MCP server) |
| `packages/mcp/scripts/*.mjs`, npm tarball | packaging (MCP server) |
| `packages/vscode/src/mcp.ts` (MCP registration) | unit (extension) + ext-integration (`test/integration/mcp.test.ts`, `packaged.test.ts`) |
| `scripts/verify-package-release.sh` (publish checks) | integration (bats: `test/publish-vscode.bats`, `test/publish-mcp.bats`) |
| `scripts/github-release.sh` (GitHub Releases of `vX.Y.Z` tags) | integration (bats: `test/github-release.bats`, `gh` stub) |
| Docs, CI config | none (CI run is the check) |

## Parallelism Assessment

| Test type | Parallel-Safe | Reason |
| --- | --- | --- |
| unit | Yes | No shared state |
| integration | Yes | Each test owns its temp repos; no network, no global git config writes (`GIT_CONFIG_GLOBAL` points to a temp file) |
| e2e | Yes | Same isolation |
| unit / integration (packages) | Yes | Each test owns its temp directories; no network; no global git config writes |
| ext-integration | No (one editor instance) | Runs serially in one VS Code instance on its own temp workspace and `--user-data-dir`; needs the network once to download VS Code |

## Gate Check Commands

| Gate | Command |
| --- | --- |
| quick | `bats test/<module>.bats` |
| full | `make check` (= `make lint` + `bats test/`) |
| bash 3.2 (macOS) | `GITFLOW_TEST_BASH=/bin/bash make check` |
| pkg-quick | `npm test -w packages/<pkg>` |
| pkg-full | `npm ci && npm run build && npm run check` (= lint + type-check + tests of every workspace) |
| ext-integration | `npm run build && xvfb-run -a npm run test:integration -w packages/vscode` (Linux; plain on macOS/Windows; `VSCODE_TEST_VERSION=1.85.0` for the engine minimum) |
| ext-package | `npm run package -w packages/vscode && xvfb-run -a npm run test:package -w packages/vscode` |
| mcp-package | `npm run package -w packages/mcp` |
| bash 3.2 (Linux, Docker) | copy the checkout into the `bash:3.2` image (`apk add git bats python3 nodejs`) and run `GITFLOW_TEST_BASH=/usr/local/bin/bash bats test/` |
