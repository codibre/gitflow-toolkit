# Design

This document records the design decisions taken before implementation. It is the input for the requirements and task breakdown.

## Scope

In scope:

- Creating branches from the correct base with standard names.
- Computing the next version and committing the bump at the start of release and hotfix branches.
- Opening the pull requests that finish a release or hotfix, including back-merges.
- Tagging the main branch with the released version.

Out of scope:

- Build, test, deployment and CI/CD pipelines of consumer projects.
- Merging pull requests. The toolkit only opens them; humans (or the host's rules) merge.
- Creating initial tags or a `develop` branch in existing projects. Each project adopts the flow at its own pace.

## Branch model

| Branch | Base | Lifetime | Purpose |
| --- | --- | --- | --- |
| `main` | — | permanent | Released code. Every commit that reaches it is a release or hotfix. |
| `develop` | `main` | permanent | Integration branch for the next release. |
| `feat/<name>` | `develop` | short | New features. |
| `bugfix/<name>` | `develop` | short | Non-urgent fixes. |
| `chore/<name>` | `develop` | short | Maintenance with no behavior change. |
| `docs/<name>` | `develop` | short | Documentation only. |
| `release/X.Y.Z` | `develop` | short | Release stabilization. |
| `hotfix/X.Y.Z` | `main` | short | Urgent fix to the released version. |

Only the prefixes above are accepted. `<name>` must match `^[a-z0-9][a-z0-9._-]*$`; the toolkit does not impose any ticket or ID format.

Branch names (`main`, `develop`) are configurable, for example to use `master`.

## Merge policy

GitHub's "Rebase and merge" always rewrites commit SHAs. Git-flow depends on `main` and `develop` sharing ancestry, so rewriting the commits that move between long-lived branches leads to duplicated commits, noisy release diffs, repeated conflicts, and broken `git describe` / `git branch --contains`.

Policy:

| Pull request | Merge method |
| --- | --- |
| `feat/*`, `bugfix/*`, `chore/*`, `docs/*` → `develop` or `release/*` | rebase |
| `release/*` → `main`, `hotfix/*` → `main` | merge commit |
| back-merge `main` → `develop` (or the open `release/*`) | merge commit |

Short-lived history stays linear; merge commits appear only at release points. On GitHub this can be enforced with rulesets (`allowed_merge_methods` per target branch); see [merge-policy.md](merge-policy.md) for the rationale and the recommended rulesets.

## Versioning

- Semantic versioning, `X.Y.Z`. Tags use a configurable prefix (default `v`).
- `start release`: **minor** bump by default (`X.(Y+1).0`). Major or an explicit version are manual opt-ins (`--major`, `--version X.Y.Z`).
- `start hotfix`: **patch** bump (`X.Y.(Z+1)`), automatic.
- The first commit of a release or hotfix branch is the bump: `chore(release): bump version to X.Y.Z`.
- The current version is the highest of: the version file, existing tags, remote `hotfix/*` branches and, for releases only, remote `release/*` branches (a hotfix patches the released version, so an open release must not move it). This prevents two concurrent hotfixes from claiming the same number.
- Guards:
  - Only one `release/*` may be open at a time.
  - A release cannot start if the target tag already exists.
  - A hotfix whose version is already taken (tag or remote branch) moves to the next free patch number.
- Tags are created on `main` **after** the merge (`gitflow tag`, usually run by CI), never on the release branch, so the tag points at the commit that actually shipped.

## Finishing a release or hotfix

`gitflow finish` on a `release/*` or `hotfix/*` branch:

1. Pushes the branch.
2. Opens a pull request to `main`.
3. After that pull request is merged, `gitflow sync` opens the back-merge pull request from `main` to `develop`. If a hotfix finishes while a `release/*` is open, the back-merge targets that release branch instead, as git-flow prescribes.

On a `feat/*`, `bugfix/*`, `chore/*` or `docs/*` branch, `gitflow finish` pushes it and opens a pull request to `develop`.

When the GitHub CLI (`gh`) is available, pull requests are opened through it. Otherwise the toolkit pushes the branches and prints the compare URLs and the commands to run, which keeps it independent of the git host.

## Version adapters

An adapter exposes two operations: `get` (print the current version) and `set <version>`. Each adapter uses its own ecosystem's runtime, which is guaranteed to exist in such projects, instead of fragile text substitution.

| Adapter | Files | Runtime |
| --- | --- | --- |
| `node` | `package.json`, plus `package-lock.json` when present | `node` |
| `python` | `pyproject.toml`: `[project].version` (PEP 621) or `[tool.poetry].version` | `python3` 3.11+ (`tomllib` to read; targeted in-section edit to write) |
| `text` | `VERSION` holding only `X.Y.Z` | `bash` |

The adapter is auto-detected from the files present and can be overridden in the config. New adapters are standalone scripts that implement the same interface.

Dynamic versions (for example `setuptools-scm`) are out of scope for the initial adapters.

## Configuration

Optional file `.gitflow-toolkit` at the consumer repository root:

```ini
main_branch=main        # e.g. master
develop_branch=develop
remote=origin
tag_prefix=v
version_adapter=auto    # auto | node | python | text
version_file=           # optional, for monorepos or subfolders
```

## Machine-readable output

Integrations (editor extensions, scripts, AI assistants) never parse human text and never re-implement the flow: they run the CLI with `--json` and read one JSON document from stdout.

- `--json` is accepted by `start`, `finish`, `sync`, `tag` and `status`. When it is present, stdout is redirected to stderr for the whole run and the document is printed on a separate file descriptor, so no git, gh or info line can reach stdout. Without it, output is unchanged.
- The document is an envelope with `schemaVersion` (`1`), `command`, `ok`, `exitCode`, `result`, `warnings` and `error`. Fields may be added within a schema version, never removed or retyped.
- `die`, `usage_error` and `warn` record their messages in a per-run temporary directory, because they often run inside `$(...)` subshells; the top-level shell prints the document from its `EXIT` trap, which subshells do not inherit. A failure therefore still reports the partial `result` and the same error message the human mode prints.
- Encoding is pure bash (escapes for `"`, `\` and control characters, UTF-8 passed through), keeping "only `git` and `bash`".
- `gitflow status` is read-only and uses local refs unless `--fetch` is given, because editors run it after every git change. Fields it cannot compute become `null` with a warning. Its next versions come from the same resolver as `start`, and its action hints run the commands' own checks; they stay advisory.

## Distribution

The CLI is distributed through git only: `install.sh` clones a release tag into the user's home and links `gitflow` into `~/.local/bin`; `make install` copies a checkout under `PREFIX` (default `/usr/local`); projects may also pin it as a submodule. Package-manager distribution of the CLI (e.g. a Homebrew tap) may come later.

The editor integrations under `packages/` are published separately and each carries a copy of the CLI of the commit it is built from, so their users need only `git` and `bash`: the VS Code / Cursor extension (`.vsix` on the Visual Studio Marketplace and Open VSX, `vscode-vX.Y.Z` tags) and the MCP server (`@codibre/gitflow-toolkit-mcp` on npm, `mcp-vX.Y.Z` tags). Neither installs a `gitflow` command; the CLI itself stays git-only.

## Quality

- Shell code checked with `shellcheck`.
- Behavior tested with `bats` against temporary git repositories (branch creation, bumps per adapter, concurrency guards, finish without `gh`, JSON output).
- MIT licensed, documentation in English.
