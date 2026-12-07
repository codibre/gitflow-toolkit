# Testing

Derived from the approved cli-core design (testing strategy section).

## Tools

- `bats-core` 1.10+ — all tests (`test/*.bats`)
- `shellcheck` 0.9+ — every shell file (`bin/gitflow`, `install.sh`, `lib/**/*.sh`, `adapters/node`, `adapters/text`, `test/helpers/*.bash`)
- Adapter runtimes for adapter tests: Node.js LTS, Python 3.11+

## Test Types

| Type | What | How |
| --- | --- | --- |
| unit | Pure functions (`semver`, `config` parsing) and standalone adapters | Source the lib or exec the adapter; fixtures compared with `cmp` |
| integration | `lib/git.sh`, `lib/resolve.sh`, `lib/pr.sh` and each command | Fresh scenario per test in `$BATS_TEST_TMPDIR`: bare repo as remote + clone with `main`/`develop`; `gh` stub on `PATH` |
| e2e | Full release cycle through `bin/gitflow` | Same scenario builder, multiple commands in sequence |

## Test Coverage Matrix

| Code layer | Required test type |
| --- | --- |
| `lib/semver.sh`, `lib/config.sh` | unit |
| `adapters/*` | unit |
| `lib/core.sh`, `bin/gitflow` dispatch | integration (through the CLI) |
| `lib/git.sh`, `lib/adapter.sh`, `lib/resolve.sh`, `lib/pr.sh` | integration |
| `lib/commands/*` | integration |
| Full cycle | e2e |
| Docs, CI config | none (CI run is the check) |

## Parallelism Assessment

| Test type | Parallel-Safe | Reason |
| --- | --- | --- |
| unit | Yes | No shared state |
| integration | Yes | Each test owns its temp repos; no network, no global git config writes (`GIT_CONFIG_GLOBAL` points to a temp file) |
| e2e | Yes | Same isolation |

## Gate Check Commands

| Gate | Command |
| --- | --- |
| quick | `bats test/<module>.bats` |
| full | `make check` (= `make lint` + `bats test/`) |
| bash 3.2 (macOS) | `GITFLOW_TEST_BASH=/bin/bash make check` |
