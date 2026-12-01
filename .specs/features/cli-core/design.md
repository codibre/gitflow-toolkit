# CLI Core Design

**Spec**: `.specs/features/cli-core/spec.md`
**Status**: Implemented

---

## Architecture Overview

A single entry point dispatches to command modules. Commands depend on a few small libraries; libraries never depend on commands. Version adapters are standalone executables behind a two-operation contract, so the core never parses JSON or TOML itself.

```mermaid
graph TD
    CLI[bin/gitflow] --> CMD_START[commands/start.sh]
    CLI --> CMD_FINISH[commands/finish.sh]
    CLI --> CMD_SYNC[commands/sync.sh]
    CLI --> CMD_TAG[commands/tag.sh]
    CLI --> CMD_HELP[commands/help.sh]

    CMD_START --> RESOLVE[lib/resolve.sh]
    CMD_START --> GIT[lib/git.sh]
    CMD_START --> ADAPTER[lib/adapter.sh]
    CMD_FINISH --> PR[lib/pr.sh]
    CMD_SYNC --> PR
    CMD_TAG --> ADAPTER
    CMD_TAG --> GIT

    RESOLVE --> SEMVER[lib/semver.sh]
    RESOLVE --> GIT
    RESOLVE --> ADAPTER
    PR --> GIT

    ADAPTER --> NODE[adapters/node]
    ADAPTER --> PY[adapters/python]
    ADAPTER --> TXT[adapters/text]

    ALL[every module] -.-> CORE[lib/core.sh + lib/config.sh]
```

Flow of `gitflow start release`:

```mermaid
sequenceDiagram
    participant U as User
    participant S as start.sh
    participant G as git.sh
    participant R as resolve.sh
    participant A as adapter
    U->>S: gitflow start release
    S->>G: assert clean repo, fetch remote (+tags)
    S->>G: assert no remote release/*
    S->>R: next_version minor (base = remote develop)
    R->>A: get (version file read from base via git show)
    R->>G: list tags + remote release/hotfix branches
    R-->>S: 1.5.0
    S->>G: create release/1.5.0 from remote develop
    S->>A: set 1.5.0 (prints touched files)
    S->>G: commit touched files, push -u
```

---

## Code Reuse Analysis

Greenfield repository: nothing to reuse internally. External building blocks:

| Building block | Use |
| --- | --- |
| `git for-each-ref`, `git ls-remote`, `git show <ref>:<path>` | Listing branches/tags and reading the base version without checking it out |
| `gh pr list` / `gh pr create` / `gh auth status` | Optional PR integration |
| `node` (JSON scanner script) | Node adapter |
| `python3` `tomllib` | Python adapter (read); line-targeted edit (write) |
| `bats-core`, `shellcheck` | Tests and lint (dev only) |

---

## Repository Layout

```
bin/gitflow                  # entry point
lib/core.sh                  # logging, die, require_cmd, path resolution
lib/config.sh                # .gitflow-toolkit parsing and defaults
lib/git.sh                   # repo state checks, fetch, refs, push
lib/semver.sh                # parse, validate, compare, bump
lib/resolve.sh               # current/next version from all sources
lib/adapter.sh               # adapter detection and invocation
lib/pr.sh                    # gh integration and no-gh fallback
lib/commands/{start,finish,sync,tag,help}.sh
adapters/node                # executable (bash shim) + adapters/node.js
adapters/python              # executable (python3 script)
adapters/text                # executable (bash)
test/*.bats                  # one file per module/command
test/helpers/                # temp repos, gh stub, fixtures loader
test/fixtures/{node,python,text}/ # version files and expected outputs
docs/merge-policy.md         # P2: merge methods and rulesets
VERSION                      # the toolkit's own version
```

---

## Components

### bin/gitflow (entry point)

- **Purpose**: Resolve the install directory, load libraries, dispatch `start|finish|sync|tag|help|--help|--version`.
- **Interfaces**: `gitflow <command> [args]`; exit `0` success, `1` failed precondition/operation, `2` usage error.
- **Dependencies**: `lib/*`.
- **Notes**: Resolves its own directory following symlinks without `readlink -f` (not available on macOS bash 3.2 environments), so it works from a submodule, a clone or a symlink in `PATH`.

### lib/core.sh

- **Purpose**: Shared primitives.
- **Interfaces**:
  - `die <msg>` — print `gitflow: error: <msg>` to stderr, exit 1
  - `usage_error <msg>` — same, exit 2
  - `warn <msg>`, `info <msg>` — stderr / stdout
  - `require_cmd <cmd> <hint>` — fail naming the missing runtime (ADAPT-07)

### lib/config.sh

- **Purpose**: Load `.gitflow-toolkit` from the repo root into `GF_*` variables (CONF-01..04).
- **Interfaces**: `config_load` sets `GF_MAIN_BRANCH`, `GF_DEVELOP_BRANCH`, `GF_REMOTE`, `GF_TAG_PREFIX`, `GF_VERSION_ADAPTER`, `GF_VERSION_FILE`.
- **Notes**: Read line by line with `while IFS= read -r`; accepts blank lines, `#` comments and `key=value` with optional trailing `# comment`; trims whitespace; unknown key or malformed line → `die` with line number. Values are validated (branch names via `git check-ref-format --branch`, adapter in `auto|node|python|text`). Never `source`d.

### lib/git.sh

- **Purpose**: All git interaction behind small functions, so commands stay readable and tests can target behavior.
- **Interfaces**:
  - `git_assert_repo` — inside a work tree, not detached, no rebase/merge/cherry-pick in progress
  - `git_assert_clean` — no staged/unstaged/untracked-but-not-ignored changes
  - `git_fetch` — `git fetch --prune --tags <remote>`; failure → `die` (no stale refs)
  - `git_remote_branch_exists <branch>`, `git_local_branch_exists <branch>`
  - `git_remote_branches <pattern>` — e.g. `release/*`, from `refs/remotes/<remote>/`
  - `git_tags <prefix>` — tags matching `<prefix>X.Y.Z`
  - `git_show_file <ref> <path> <dest>` — extract the version file from a ref into a temp file
  - `git_create_branch <name> <start-ref>`, `git_commit_paths <msg> <paths...>`, `git_push_new <branch>`
  - `git_remote_web_url` — `https://github.com/<o>/<r>` for GitHub remotes (ssh or https), empty otherwise

### lib/semver.sh

- **Purpose**: Pure functions on `X.Y.Z` strings (VER-04, ADAPT-05).
- **Interfaces**: `semver_valid <v>`, `semver_cmp <a> <b>` (prints -1/0/1), `semver_max <v...>`, `semver_bump <major|minor|patch> <v>`.
- **Notes**: Numeric comparison per component with bash arithmetic; rejects leading `v`, pre-release and build metadata.

### lib/resolve.sh

- **Purpose**: Single source for "current" and "next" version (VER-01..04, HOT-02/04, REL-03/05).
- **Interfaces**:
  - `resolve_current <base-ref>` — max of file version on `<base-ref>`, tags, remote `release/*` and `hotfix/*`; warns when the file is behind (VER-02)
  - `resolve_next <kind> <base-ref> [explicit]` — `kind` = `minor|major|patch`; for `patch`, increments until neither tag nor remote `hotfix/<v>` exists
- **Notes**: Branch/tag names that are not valid semver are ignored.

### lib/adapter.sh

- **Purpose**: Choose and call the version adapter (ADAPT-03/04).
- **Interfaces**: `adapter_detect` (honours `GF_VERSION_ADAPTER`/`GF_VERSION_FILE`), `adapter_get <file>`, `adapter_set <file> <version>` (prints touched paths, one per line).
- **Detection**: `package.json` → node; `pyproject.toml` → python; `VERSION` → text; more than one → `die` asking for `version_adapter`; none → `die`.

### Adapter contract (adapters/<name>)

Standalone executables, testable without the core:

```
adapters/<name> get <version-file>              → prints X.Y.Z, exit 0
adapters/<name> set <version-file> <X.Y.Z>      → rewrites file(s), prints each touched path, exit 0
any failure                                      → message on stderr, exit non-zero
```

`get` receives a path (possibly a temp file extracted from another ref), so it must not depend on sibling files. `set` runs on the working tree and may touch sibling files (lock files).

#### adapters/node

- Bash shim that requires `node` and runs `adapters/node.js`.
- `node.js` implements a tiny string-aware JSON scanner that finds the byte range of the target value (top-level `version`; in `package-lock.json` also `packages[""].version`) and splices the new value in. Everything else stays byte-for-byte (ADAPT-06), including indentation style, CRLF and the final newline.
- `JSON.parse` is used only to validate input and read the value.

#### adapters/python

- `python3` script; requires 3.11+ (`tomllib`), checked at start.
- `get`: `tomllib` reads `[project].version` and `[tool.poetry].version`; if both exist they must be equal; `dynamic` version → error.
- `set`: reads bytes, walks lines tracking the current table header, replaces only the `version = "…"` line inside the target table(s), preserving quote style, spacing, inline comment and line endings. Re-parses the result with `tomllib` and checks the new value before writing.

#### adapters/text

- Pure bash, no runtime. Default file `VERSION`.
- `get`: content must be exactly `X.Y.Z` with an optional final newline (LF or CRLF).
- `set`: writes the new version keeping the original line ending, or none if the file had none.

### lib/pr.sh

- **Purpose**: Open pull requests or fall back (FIN-02/03, SYNC-04).
- **Interfaces**: `pr_open <base> <head> <title> <body>` → prints the PR URL.
- **Logic**: `gh` present and `gh auth status` ok → `gh pr list --head <head> --base <base> --state open --json url` (reuse if found) else `gh pr create`. Otherwise print the compare URL `…/compare/<base>...<head>?expand=1` for GitHub remotes or the branch pair for other hosts; exit 0.

### lib/commands/

| Command | Requirements | Key steps |
| --- | --- | --- |
| `start <feat\|bugfix\|chore\|docs> <name>` | START-01..07 | validate type/name → repo+clean checks → fetch → develop exists → branch free locally and remotely → `git switch -c <type>/<name> --no-track <remote>/<develop>` |
| `start release [--major\|--version X.Y.Z]` | REL-01..06 | checks → fetch → no remote `release/*` → `resolve_next` on `<remote>/<develop>` → branch → `adapter_set` → commit → push |
| `start hotfix` | HOT-01..04 | checks → fetch → `resolve_next patch` on `<remote>/<main>` → branch → bump → commit → push; push rejected → "run again" |
| `finish` | FIN-01..06 | branch is `release/<v>` or `hotfix/<v>` → push → `pr_open <main> <branch> "chore(release): <v>"` → merge-commit reminder |
| `sync` | SYNC-01..05 | fetch → target = open remote `release/*` or develop → `git rev-list --count <target>..<main>` = 0 → nothing to do; else `pr_open` + reminder |
| `tag` | TAG-01..04 | on main branch → version via adapter → tag exists? same commit → no-op, other → die → `git tag -a` + push |
| `help` / `--version` | HELP-01..03 | static text per command; version from `VERSION` |

---

## Data Models

Configuration (`.gitflow-toolkit`, all optional):

| Key | Default | Validation |
| --- | --- | --- |
| `main_branch` | `main` | `git check-ref-format --branch` |
| `develop_branch` | `develop` | same |
| `remote` | `origin` | must exist in `git remote` |
| `tag_prefix` | `v` | `^[A-Za-z0-9._/-]*$` |
| `version_adapter` | `auto` | `auto\|node\|python\|text` |
| `version_file` | adapter default | relative path inside the repo, no `..` |

Commit and PR texts:

| Item | Format |
| --- | --- |
| Bump commit | `chore(release): bump version to <v>` |
| Finish PR title | `chore(release): <v>` |
| Sync PR title | `chore(release): back-merge <main> into <target>` |
| Tag | `<tag_prefix><v>`, annotated, message `Release <v>` |

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| --- | --- | --- |
| Precondition fails (dirty tree, wrong branch, missing develop) | `die` before any mutation | Clear message, nothing changed |
| Fetch fails | `die` | No branch created from stale refs |
| Adapter fails during `set` | Branch already created → delete the new local branch, restore working tree | Repo back to the original branch |
| Push of a new release/hotfix branch fails | Keep local branch (REL-06); hotfix "already exists" → "run again" (HOT-03) | User can retry or push manually |
| `gh` missing / unauthenticated | Fallback output, exit 0 | Push done, URL printed |
| Unexpected command failure | `set -euo pipefail` + `trap` on ERR prints the failing step | Non-zero exit with context |

All mutations happen after every check passes; `start` records the original branch and returns to it on failure before the push step.

---

## Testing Strategy

- **bats-core** tests, one file per lib/command; each test builds a fresh scenario in `$BATS_TEST_TMPDIR`: a bare repo as `origin` plus a clone, seeded with `main`, `develop` and a version file.
- **`gh` stub**: a script placed first on `PATH` that records its arguments and returns canned output; a variant simulates "not authenticated".
- **Adapters** tested standalone against fixtures with byte comparison (`cmp`), including CRLF, tabs, no final newline, lock file, poetry and PEP 621 variants.
- **Bash 3.2**: tests call the CLI through `${GITFLOW_TEST_BASH:-bash}`; the macOS CI job sets it to `/bin/bash` (3.2).
- **CI** (GitHub Actions): `shellcheck` on all shell files; bats matrix on `ubuntu-latest` and `macos-latest`; Node LTS and Python 3.11 available for adapter tests.
- **End-to-end** test covering the success criterion cycle.

---

## Tech Decisions

| Decision | Choice | Rationale |
| --- | --- | --- |
| Adapters as executables, not sourced functions | `adapters/<name> get\|set` | Language-native parsing, independent tests, new adapters without touching the core |
| Node write strategy | String-aware scanner + splice | `JSON.stringify` reformats the file; `npm version` needs npm and runs lifecycle scripts |
| Python write strategy | Table-aware line edit + `tomllib` re-validation | No third-party TOML writer on a vanilla Python |
| Reading the base version | `git show <remote>/<base>:<file>` to a temp file | Works without checking out the base branch |
| Bats distribution | Installed in CI and by developers, not vendored | Keeps submodule consumers free of nested submodules |
| Toolkit version | Plain `VERSION` file, managed by the `text` adapter | The toolkit releases itself with its own flow |
