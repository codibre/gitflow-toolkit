# Testing

Derived from the approved cli-core design (testing strategy section).

## Tools

- `bats-core` 1.10+ — all tests (`test/*.bats`)
- `shellcheck` 0.9+ — every shell file (`bin/gitflow`, `install.sh`, `lib/**/*.sh`, `adapters/node`, `adapters/text`, `test/helpers/*.bash`)
- Adapter runtimes for adapter tests: Node.js LTS, Python 3.11+
- `python3` also parses the `--json` output in tests (`json_value` / `json_text` in `test/helpers/common.bash`); the CLI itself never needs it
- `vitest` — TypeScript packages (`packages/*/test/*.test.ts`), with `eslint` (typescript-eslint) and `tsc` type-checking; Node.js 22.12+ for the tooling (the client itself targets Node.js 20+)

## Test Types

| Type | What | How |
| --- | --- | --- |
| unit | Pure functions (`semver`, `config` parsing) and standalone adapters | Source the lib or exec the adapter; fixtures compared with `cmp` |
| integration | `lib/git.sh`, `lib/resolve.sh`, `lib/pr.sh` and each command | Fresh scenario per test in `$BATS_TEST_TMPDIR`: bare repo as remote + clone with `main`/`develop`; `gh` stub on `PATH` |
| e2e | Full release cycle through `bin/gitflow` | Same scenario builder, multiple commands in sequence |
| unit (packages) | TypeScript modules of `packages/*` | vitest; the CLI is replaced by a fake script (`packages/client/test/fixtures/fake-gitflow`) that records argv, cwd and environment and prints canned JSON, exit codes, signals and delays; file system and platform are injected (`Host`) to simulate Windows |
| integration (packages) | `packages/client` against the real `bin/gitflow` | vitest smoke test in a temporary bare remote + clone, with an isolated git config and an unauthenticated `gh` |
| ext-integration | VS Code extension in the editor host | `@vscode/test-electron` smoke suite (added with the extension) |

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
| VS Code extension contributions | ext-integration |
| Docs, CI config | none (CI run is the check) |

## Parallelism Assessment

| Test type | Parallel-Safe | Reason |
| --- | --- | --- |
| unit | Yes | No shared state |
| integration | Yes | Each test owns its temp repos; no network, no global git config writes (`GIT_CONFIG_GLOBAL` points to a temp file) |
| e2e | Yes | Same isolation |
| unit / integration (packages) | Yes | Each test owns its temp directories; no network; no global git config writes |

## Gate Check Commands

| Gate | Command |
| --- | --- |
| quick | `bats test/<module>.bats` |
| full | `make check` (= `make lint` + `bats test/`) |
| bash 3.2 (macOS) | `GITFLOW_TEST_BASH=/bin/bash make check` |
| pkg-quick | `npm test -w packages/<pkg>` |
| pkg-full | `npm ci && npm run build && npm run check` (= lint + type-check + tests of every workspace) |
| ext-integration | `xvfb-run -a npm run test:integration -w packages/vscode` (Linux; plain on macOS/Windows) |
| bash 3.2 (Linux, Docker) | copy the checkout into the `bash:3.2` image (`apk add git bats python3 nodejs`) and run `GITFLOW_TEST_BASH=/usr/local/bin/bash bats test/` |
