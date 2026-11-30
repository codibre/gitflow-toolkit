# CLI Core Tasks

**Design**: `.specs/features/cli-core/design.md`
**Testing**: `.specs/codebase/TESTING.md`
**Status**: Done

Every task follows TDD (red → green → refactor), ships its own tests and ends with one commit. All tasks branch from `develop` as `feat/<task-slug>` (or `chore/…` / `docs/…`) and merge by rebase.

---

## Delivery

All tasks are delivered. Pull requests are in `codibre/gitflow-toolkit`, merged into `develop` with rebase.

| Task | Delivered in | Tests (file) |
| --- | --- | --- |
| T1 entry point, core, harness | #2 | 8 (`cli.bats`, incl. later dispatch guards) |
| T2 CI workflow | #2, timeout in #9 | — |
| T3 semver | #3 | 18 (`semver.bats`) |
| T4 config | #5, macOS path fix in #20 | 24 (`config.bats`) |
| T5 node adapter | #6 | 20 (`adapter-node.bats`) |
| T6 python adapter | #8 | 26 (`adapter-python.bats`) |
| T7 text adapter | #4 | 13 (`adapter-text.bats`) |
| T8 git lib | #7 | 24 (`git.bats`) |
| T9 adapter lib | #11 | 18 (`adapter.bats`) |
| T10 version resolver | #17 (incl. AD-008) | 29 (`resolve.bats`) |
| T11 start work branches | #12 | 18 (`start-work.bats`) |
| T12 start release | #21 | 17 (`start-release.bats`) |
| T13 start hotfix | #21 | 11 (`start-hotfix.bats`) |
| T14 pr lib | #10 | 9 (`pr.bats`) |
| T15 finish | #15 | 19 (`finish.bats`, shared with T21) |
| T16 tag | #14 | 12 (`tag.bats`) |
| T17 sync | #16 | 13 (`sync.bats`) |
| T18 help | #22 | 16 (`help.bats`) |
| T19 merge-policy docs, README | #19, aligned in this PR | — |
| T20 end-to-end cycle | #23 | 3 (`e2e.bats`, one per adapter) |
| T21 finish for work branches (P3) | #18 | in `finish.bats` |

Not planned as tasks but delivered: module autoload and dispatch by command name (#13, AD-010).

**Total:** 298 bats tests, shellcheck clean.

---

## Execution Plan

### Phase 1: Foundation (sequential)

```
T1 → T2
```

### Phase 2: Building blocks (parallel)

```
T1 ─┬→ T3 [P] semver
    ├→ T4 [P] config
    ├→ T5 [P] node adapter
    ├→ T6 [P] python adapter
    ├→ T7 [P] text adapter
    └→ T8 [P] git lib
```

### Phase 3: Composition

```
T4, T5, T6, T7 ──→ T9 adapter lib
T3, T8, T9 ──────→ T10 resolve
T4, T8 ──────────→ T11 start (work branches)
T8 ──────────────→ T14 pr lib
```

### Phase 4: Commands

```
T10, T11 → T12 start release → T13 start hotfix
T14 ─────┬→ T15 finish ──→ T21 finish work branches (P3)
         └→ T17 sync
T8, T9 ────→ T16 tag
```

### Phase 5: Wrap-up

```
T12, T13, T15, T16, T17 → T18 help
T15, T17 ───────────────→ T19 merge-policy docs + README
T12, T13, T15, T16, T17 → T20 e2e cycle
```

---

## Task Breakdown

### T1: Scaffold entry point, core lib and test harness

**What**: `bin/gitflow` dispatcher (with `--version` and unknown-command handling), `lib/core.sh`, `VERSION` (`0.1.0`), `Makefile` (`lint`, `test`, `check`), `test/helpers/common.bash` (scenario builder: bare remote + clone with `main`/`develop`; isolated `GIT_CONFIG_GLOBAL`; `GITFLOW_TEST_BASH` runner).
**Where**: `bin/gitflow`, `lib/core.sh`, `VERSION`, `Makefile`, `test/helpers/common.bash`, `test/cli.bats`
**Depends on**: None
**Requirement**: HELP-03 (partial: `--version`), exit-code convention
**Done when**:
- [x] `gitflow --version` prints `0.1.0`; unknown command exits 2 with message on stderr
- [x] Entry point works when invoked through a symlink
- [x] Scenario builder creates a repo whose `origin` has `main` and `develop`
- [x] Gate passes: `make check` — 4 tests
**Tests**: integration
**Gate**: full
**Commit**: `feat(cli): add entry point, core helpers and test harness`

### T2: CI workflow

**What**: GitHub Actions workflow running `make lint` and `make test` on `ubuntu-latest` and `macos-latest` (macOS job with `GITFLOW_TEST_BASH=/bin/bash`), with Node LTS and Python 3.11.
**Where**: `.github/workflows/ci.yml`
**Depends on**: T1
**Requirement**: Success criteria (CI on Linux and macOS, shellcheck)
**Done when**:
- [x] Workflow green on both OSes for the T1 suite
- [x] Triggered on pull requests to `develop`, `main`, `release/**`, `hotfix/**`
**Tests**: none
**Gate**: CI run
**Commit**: `ci: run lint and tests on linux and macos`

### T3: semver lib [P]

**What**: `semver_valid`, `semver_cmp`, `semver_max`, `semver_bump`.
**Where**: `lib/semver.sh`, `test/semver.bats`
**Depends on**: T1
**Requirement**: VER-04, ADAPT-05 (validation)
**Done when**:
- [x] Rejects `v1.0.0`, `1.0`, `1.0.0-beta`, `1.0.0+1`, leading zeros
- [x] `1.10.0` > `1.9.0`; bump major/minor/patch reset lower parts
- [x] Gate passes: `bats test/semver.bats` — ≥12 tests
**Tests**: unit
**Gate**: quick
**Commit**: `feat(semver): add parse, compare and bump helpers`

### T4: config lib [P]

**What**: `config_load` reading `.gitflow-toolkit` into `GF_*` with defaults and validation, never sourcing the file.
**Where**: `lib/config.sh`, `test/config.bats`
**Depends on**: T1
**Requirement**: CONF-01..04
**Done when**:
- [x] Defaults when file is absent; comments, blank lines and trailing comments accepted
- [x] Unknown key / malformed line / invalid value → exit 1 naming the line
- [x] A value like `$(touch x)` is stored literally and nothing is executed
- [x] Gate passes: `bats test/config.bats` — ≥10 tests
**Tests**: unit
**Gate**: quick
**Commit**: `feat(config): load and validate .gitflow-toolkit`

### T5: node adapter [P]

**What**: `adapters/node` shim + `adapters/node.js` scanner implementing `get`/`set`, including `package-lock.json`.
**Where**: `adapters/node`, `adapters/node.js`, `test/adapter-node.bats`, `test/fixtures/node/`
**Depends on**: T1
**Requirement**: ADAPT-01, ADAPT-05, ADAPT-06, ADAPT-07
**Done when**:
- [x] Byte-identical output vs. expected fixtures: 2-space, tabs, CRLF, no final newline, nested `"version"` keys untouched, lock file v2/v3
- [x] Missing `node` → exit non-zero naming it; non-semver value → error
- [x] Gate passes: `bats test/adapter-node.bats` — ≥10 tests
**Tests**: unit
**Gate**: quick
**Commit**: `feat(adapters): add node version adapter`

### T6: python adapter [P]

**What**: `adapters/python` implementing `get`/`set` for `[project]` and `[tool.poetry]`.
**Where**: `adapters/python`, `test/adapter-python.bats`, `test/fixtures/python/`
**Depends on**: T1
**Requirement**: ADAPT-02, ADAPT-05, ADAPT-06, ADAPT-07; edge cases (both tables, CRLF)
**Done when**:
- [x] Byte-identical fixtures: PEP 621, Poetry, both equal, single quotes, inline comment, CRLF
- [x] Both tables with different versions → error; `dynamic` version → error; Python < 3.11 → error
- [x] Gate passes: `bats test/adapter-python.bats` — ≥10 tests
**Tests**: unit
**Gate**: quick
**Commit**: `feat(adapters): add python version adapter`

### T7: text adapter [P]

**What**: `adapters/text` (pure bash) for a `VERSION` file.
**Where**: `adapters/text`, `test/adapter-text.bats`, `test/fixtures/text/`
**Depends on**: T1
**Requirement**: ADAPT-05, ADAPT-06, ADAPT-08
**Done when**:
- [x] LF, CRLF and no-final-newline preserved; extra content or non-semver → error
- [x] Gate passes: `bats test/adapter-text.bats` — ≥6 tests
**Tests**: unit
**Gate**: quick
**Commit**: `feat(adapters): add text version adapter`

### T8: git lib [P]

**What**: Repo-state checks, fetch, ref listing, `git_show_file`, branch/commit/push helpers, `git_remote_web_url`.
**Where**: `lib/git.sh`, `test/git.bats`
**Depends on**: T1
**Requirement**: START-06, START-07 (support), edge cases (outside repo, no remote, offline, detached, mid-rebase)
**Done when**:
- [x] Each assertion fails with a clear message in its scenario
- [x] Remote branch/tag listing honours patterns; web URL for ssh and https GitHub remotes, empty otherwise
- [x] Gate passes: `bats test/git.bats` — ≥14 tests
**Tests**: integration
**Gate**: quick
**Commit**: `feat(git): add repository state and ref helpers`

### T9: adapter lib

**What**: `adapter_detect`, `adapter_get`, `adapter_set` honouring `version_adapter`/`version_file`.
**Where**: `lib/adapter.sh`, `test/adapter.bats`
**Depends on**: T4, T5, T6, T7
**Requirement**: ADAPT-03, ADAPT-04; edge case `version_file` in subfolder
**Done when**:
- [x] Detection for each single file, error for several or none, override by config
- [x] Gate passes: `bats test/adapter.bats` — ≥7 tests
**Tests**: integration
**Gate**: quick
**Commit**: `feat(adapters): detect and dispatch version adapters`

### T10: version resolver

**What**: `resolve_current` and `resolve_next` combining file, tags and remote branches.
**Where**: `lib/resolve.sh`, `test/resolve.bats`
**Depends on**: T3, T8, T9
**Requirement**: VER-01..04, HOT-02, HOT-04, REL-03, REL-05
**Done when**:
- [x] Highest source wins; warning when file is behind; non-semver refs ignored
- [x] Patch skips taken hotfix branches and tags; explicit version must be greater
- [x] Gate passes: `bats test/resolve.bats` — ≥10 tests
**Tests**: integration
**Gate**: quick
**Commit**: `feat(resolve): compute current and next versions`

### T11: start work branches

**What**: `gitflow start feat|bugfix|chore|docs <name>`.
**Where**: `lib/commands/start.sh`, `test/start-work.bats`
**Depends on**: T4, T8
**Requirement**: START-01..07
**Done when**:
- [x] All 7 acceptance criteria covered; base is `<remote>/<develop>` honouring config
- [x] Gate passes: `bats test/start-work.bats` — ≥9 tests
**Tests**: integration
**Gate**: quick
**Commit**: `feat(start): create work branches from develop`

### T12: start release

**What**: `gitflow start release [--major|--version X.Y.Z]`.
**Where**: `lib/commands/start.sh` (extend), `test/start-release.bats`
**Depends on**: T10, T11
**Requirement**: REL-01..06
**Done when**:
- [x] Branch on remote with exactly one bump commit touching only adapter files
- [x] Open release → error; tag exists → error; push failure keeps local branch; adapter failure restores original branch
- [x] Gate passes: `bats test/start-release.bats` — ≥9 tests (node, python and text repos)
**Tests**: integration
**Gate**: quick
**Commit**: `feat(start): cut release branches with a minor bump`

### T13: start hotfix

**What**: `gitflow start hotfix`.
**Where**: `lib/commands/start.sh` (extend), `test/start-hotfix.bats`
**Depends on**: T12
**Requirement**: HOT-01..04
**Done when**:
- [x] Base is `<remote>/<main>`; taken versions skipped; concurrent push rejection → "run again"
- [x] Gate passes: `bats test/start-hotfix.bats` — ≥6 tests
**Tests**: integration
**Gate**: quick
**Commit**: `feat(start): cut hotfix branches with a patch bump`

### T14: pr lib

**What**: `pr_open` with `gh` (reuse open PR, create otherwise) and no-`gh` fallback.
**Where**: `lib/pr.sh`, `test/pr.bats`, `test/helpers/gh-stub`
**Depends on**: T8
**Requirement**: FIN-02, FIN-03, SYNC-04
**Done when**:
- [x] Stub records `gh pr create` args; existing PR URL reused; unauthenticated or missing `gh` → compare URL (GitHub) or branch pair (other hosts), exit 0
- [x] Gate passes: `bats test/pr.bats` — ≥6 tests
**Tests**: integration
**Gate**: quick
**Commit**: `feat(pr): open pull requests with gh or print a fallback`

### T15: finish

**What**: `gitflow finish` for `release/*` and `hotfix/*`.
**Where**: `lib/commands/finish.sh`, `test/finish.bats`
**Depends on**: T14
**Requirement**: FIN-01..06
**Done when**:
- [x] Push + PR to main with title `chore(release): <v>` and merge-commit reminder; wrong branch → error; never merges
- [x] Gate passes: `bats test/finish.bats` — ≥6 tests
**Tests**: integration
**Gate**: quick
**Commit**: `feat(finish): open the release pull request`

### T16: tag

**What**: `gitflow tag`.
**Where**: `lib/commands/tag.sh`, `test/tag.bats`
**Depends on**: T8, T9
**Requirement**: TAG-01..04
**Done when**:
- [x] Annotated tag pushed; idempotent on same commit; error on other commit or wrong branch
- [x] Gate passes: `bats test/tag.bats` — ≥5 tests
**Tests**: integration
**Gate**: quick
**Commit**: `feat(tag): tag main with the released version`

### T17: sync

**What**: `gitflow sync` back-merge PR.
**Where**: `lib/commands/sync.sh`, `test/sync.bats`
**Depends on**: T14
**Requirement**: SYNC-01..05
**Done when**:
- [x] Targets open `release/*` when present, else develop; nothing to sync → exit 0; reminder printed
- [x] Gate passes: `bats test/sync.bats` — ≥5 tests
**Tests**: integration
**Gate**: quick
**Commit**: `feat(sync): open the back-merge pull request`

### T18: help

**What**: `gitflow --help`, `gitflow <command> --help`, no-arguments usage.
**Where**: `lib/commands/help.sh`, `test/help.bats`
**Depends on**: T12, T13, T15, T16, T17
**Requirement**: HELP-01..03
**Done when**:
- [x] Help text for every command and option; snapshot tests
- [x] Gate passes: `bats test/help.bats` — ≥7 tests
**Tests**: integration
**Gate**: quick
**Commit**: `feat(cli): add help for every command`

### T19: merge-policy docs and README usage

**What**: `docs/merge-policy.md` (rationale + ruleset JSON for main/develop) and README install/usage/config sections.
**Where**: `docs/merge-policy.md`, `README.md`, `docs/design.md` (link)
**Depends on**: T15, T17
**Requirement**: DOCS-01, DOCS-02
**Done when**:
- [x] Ruleset example matches this repository's own rulesets
- [x] README documents every command, the config file and installation via submodule/clone
**Tests**: none
**Gate**: `make lint` (markdown not linted; review in PR)
**Commit**: `docs: document merge policy, installation and usage`

### T20: end-to-end cycle

**What**: e2e test: start feat → start release → finish → (simulated merge commit) → tag → start hotfix → finish → tag → sync.
**Where**: `test/e2e.bats`
**Depends on**: T12, T13, T15, T16, T17
**Requirement**: Success criterion (full cycle)
**Done when**:
- [x] Cycle passes for node, python and text repos
- [x] Gate passes: `make check` — full suite green, including `GITFLOW_TEST_BASH=/bin/bash` on macOS CI
**Tests**: e2e
**Gate**: full
**Commit**: `test(e2e): cover the full release and hotfix cycle`

### T21: finish for work branches (P3)

**What**: `gitflow finish` on `feat|bugfix|chore|docs/*` opens a PR to develop.
**Where**: `lib/commands/finish.sh` (extend), `test/finish.bats`
**Depends on**: T15
**Requirement**: WFIN-01
**Done when**:
- [x] PR to develop opened (or fallback); release/hotfix behaviour unchanged
- [x] Gate passes: `bats test/finish.bats` — previous count + ≥2
**Tests**: integration
**Gate**: quick
**Commit**: `feat(finish): open pull requests for work branches`

---

## Validation

### Granularity

| Task | Scope | Status |
| --- | --- | --- |
| T1 | Entry point + core + harness (cohesive bootstrap, nothing testable without all three) | ⚠️ OK, cohesive |
| T2 | 1 workflow file | ✅ |
| T3–T10, T14, T16, T17 | 1 module + its tests | ✅ |
| T5 | Shim + script of one adapter | ✅ |
| T11–T13 | One subcommand each in `start.sh` | ✅ |
| T15, T18, T21 | 1 command | ✅ |
| T19 | 1 doc + README sections | ⚠️ OK, docs only |
| T20 | 1 test file | ✅ |

### Diagram-Definition Cross-Check

| Task | Depends on (body) | Diagram | Status |
| --- | --- | --- | --- |
| T1 | — | root | ✅ |
| T2 | T1 | T1 → T2 | ✅ |
| T3–T8 | T1 | T1 → T3..T8 | ✅ |
| T9 | T4, T5, T6, T7 | T4..T7 → T9 | ✅ |
| T10 | T3, T8, T9 | T3, T8, T9 → T10 | ✅ |
| T11 | T4, T8 | T4, T8 → T11 | ✅ |
| T12 | T10, T11 | T10, T11 → T12 | ✅ |
| T13 | T12 | T12 → T13 | ✅ |
| T14 | T8 | T8 → T14 | ✅ |
| T15 | T14 | T14 → T15 | ✅ |
| T16 | T8, T9 | T8, T9 → T16 | ✅ |
| T17 | T14 | T14 → T17 | ✅ |
| T18 | T12, T13, T15, T16, T17 | same → T18 | ✅ |
| T19 | T15, T17 | T15, T17 → T19 | ✅ |
| T20 | T12, T13, T15, T16, T17 | same → T20 | ✅ |
| T21 | T15 | T15 → T21 | ✅ |

Parallel tasks T3–T8 depend only on T1 and touch disjoint files. ✅

### Test Co-location

| Task | Layer | Matrix requires | Task says | Status |
| --- | --- | --- | --- | --- |
| T1 | `bin/gitflow`, `lib/core.sh` | integration | integration | ✅ |
| T2 | CI config | none | none | ✅ |
| T3, T4 | `semver`, `config` | unit | unit | ✅ |
| T5, T6, T7 | adapters | unit | unit | ✅ |
| T8, T9, T10, T14 | libs with git/adapters/gh | integration | integration | ✅ |
| T11–T13, T15–T18, T21 | commands | integration | integration | ✅ |
| T19 | docs | none | none | ✅ |
| T20 | full cycle | e2e | e2e | ✅ |

---

## Requirement → Task Map

| Requirements | Tasks |
| --- | --- |
| START-01..07 | T11 (T8 support) |
| ADAPT-01..08 | T5, T6, T7, T9 |
| REL-01..06 | T10, T12 |
| HOT-01..04 | T10, T13 |
| VER-01..04 | T3, T10 |
| FIN-01..06 | T14, T15 |
| TAG-01..04 | T16 |
| CONF-01..04 | T4 |
| SYNC-01..05 | T14, T17 |
| HELP-01..03 | T1, T18 |
| DOCS-01..02 | T19 |
| WFIN-01 | T21 |

**Coverage:** 54 requirements, 54 mapped, 0 unmapped.
