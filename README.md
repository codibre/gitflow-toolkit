# gitflow-toolkit

[![GitHub release](https://img.shields.io/github/v/release/codibre/gitflow-toolkit?label=CLI)](https://github.com/codibre/gitflow-toolkit/releases/latest)
[![VS Code Marketplace](https://img.shields.io/badge/VS%20Code%20Marketplace-install-007ACC)](https://marketplace.visualstudio.com/items?itemName=codibre.gitflow-toolkit)
[![Open VSX](https://img.shields.io/open-vsx/v/codibre/gitflow-toolkit?label=Open%20VSX%20(Cursor)&logo=eclipseide)](https://open-vsx.org/extension/codibre/gitflow-toolkit)
[![npm MCP server](https://img.shields.io/npm/v/@codibre/gitflow-toolkit-mcp?label=npm%20MCP&logo=npm)](https://www.npmjs.com/package/@codibre/gitflow-toolkit-mcp)

A small, language-agnostic CLI that enforces a [git-flow](https://nvie.com/posts/a-successful-git-branching-model/) workflow:
consistent branch names, automatic version bumps on release and hotfix branches, and tagging on the main branch.

> **Status:** early releases (`0.x`); the command-line interface may still change before `1.0.0`. See the [releases](https://github.com/codibre/gitflow-toolkit/tags) and [docs/design.md](docs/design.md).

```sh
curl -fsSL https://raw.githubusercontent.com/codibre/gitflow-toolkit/main/install.sh | bash
gitflow --version
```

See [Installation](#installation) for options, updates and other install methods.

## Goals

- **Only `git` and `bash` required.** Optional integrations (such as the GitHub CLI) are used when available.
- **Language-agnostic.** Versions are read and written through adapters: Node.js (`package.json`), Python (`pyproject.toml`) and plain text (`VERSION`).
- **Convention over configuration.** Market-standard defaults, overridable per repository through a single config file.
- **Opinionated only about the flow**, not about your build, CI or deployment.

## Requirements

- `git` 2.30+
- `bash` 3.2+ (the macOS default works)
- `node`, only for repositories using the `node` adapter
- `python3` 3.11+, only for repositories using the `python` adapter
- Optional: the [GitHub CLI](https://cli.github.com/) (`gh`), authenticated, to open pull requests automatically

## Installation

The toolkit installs like any command-line tool: one command puts `gitflow` on your `PATH`, available in every terminal and repository. Only `git` and `bash` are needed.

### Quick install (Linux, macOS, WSL)

1. Run the installer. It clones the latest release into `~/.local/share/gitflow-toolkit` and links the command into `~/.local/bin`:

   ```sh
   curl -fsSL https://raw.githubusercontent.com/codibre/gitflow-toolkit/main/install.sh | bash
   ```

2. If the installer warns that `~/.local/bin` is not on your `PATH`, add it to your shell profile and reload it:

   ```sh
   echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc   # or ~/.zshrc
   source ~/.bashrc                                           # or open a new terminal
   ```

3. Check the installation:

   ```sh
   gitflow --version
   gitflow help
   ```

On Windows, run these steps in Git Bash or WSL.

### Options

The installer reads these environment variables (set them on the `bash` side of the pipe):

| Variable | Default | Purpose |
| --- | --- | --- |
| `GITFLOW_VERSION` | the highest `vX.Y.Z` tag | Tag to install, e.g. `v0.1.0` |
| `GITFLOW_HOME` | `~/.local/share/gitflow-toolkit` | Install directory |
| `GITFLOW_BIN_DIR` | `~/.local/bin` | Directory that receives the `gitflow` link |
| `GITFLOW_REPO` | the GitHub repository | Repository to clone, e.g. a fork or mirror |

```sh
# Pin a version
curl -fsSL https://raw.githubusercontent.com/codibre/gitflow-toolkit/main/install.sh | GITFLOW_VERSION=v0.1.0 bash
```

The installer never overwrites a directory or a `gitflow` command it did not create; it stops with an error instead.

### Update

Run the installer again. It replaces the installation with the latest release (or `GITFLOW_VERSION`).

### Uninstall

```sh
curl -fsSL https://raw.githubusercontent.com/codibre/gitflow-toolkit/main/install.sh | bash -s -- --uninstall
```

Pass the same `GITFLOW_HOME` and `GITFLOW_BIN_DIR` used to install, if you changed them.

### System-wide install from source

Like `git` itself, the toolkit can be installed from a checkout with `make`. Check out a release tag first:

```sh
git clone --branch <tag> https://github.com/codibre/gitflow-toolkit.git
cd gitflow-toolkit
sudo make install                       # /usr/local/bin/gitflow
# make install PREFIX="$HOME/.local"    # per-user, no sudo
```

Files go to `$(PREFIX)/share/gitflow-toolkit` and `$(PREFIX)/bin/gitflow` links to them. `DESTDIR` is honored for staged and package builds. Remove with `sudo make uninstall` (same `PREFIX`).

### Pinned per repository

To pin the toolkit inside a project instead, add it as a submodule and call it by path:

```sh
git submodule add https://github.com/codibre/gitflow-toolkit.git tools/gitflow-toolkit
git -C tools/gitflow-toolkit checkout <tag>
git add tools/gitflow-toolkit && git commit -m "chore: add gitflow-toolkit"
tools/gitflow-toolkit/bin/gitflow --version
```

The entry point resolves its own location through symlinks, so it works from any path.

## Usage

```sh
gitflow start feat|bugfix|chore|docs <name>
gitflow start release [--major | --version X.Y.Z]
gitflow start hotfix
gitflow finish
gitflow sync
gitflow tag
gitflow status [--fetch]
gitflow worktree add|list|path|remove ...
gitflow --version
```

Add `--json` to any of `start`, `finish`, `sync`, `tag`, `status` or `worktree` to get the result as one JSON document on stdout (see [JSON output](#json-output)).

Help: `gitflow help` (or `gitflow --help`) lists the commands; `gitflow help <command>` or `gitflow <command> --help` describes one command and its options.

Commands that create branches or push require a git repository with the configured remote and a clean working tree. Branch-creating commands fetch the remote first and always branch from the remote-tracking base, never from a stale local copy. Exit codes: `0` success, `1` failure, `2` usage error.

**The toolkit never merges.** It creates branches, commits version bumps, pushes and opens pull requests; merging is up to you and your host's rules.

### `gitflow start feat|bugfix|chore|docs <name>`

Creates `<type>/<name>` from the remote `develop` and checks it out. `<name>` must match `^[a-z0-9][a-z0-9._-]*$`; no ticket or ID format is imposed. Fails if the branch already exists locally or on the remote, or if `develop` does not exist on the remote. Nothing is pushed.

### `gitflow start release [--major | --version X.Y.Z]`

Creates `release/X.Y.Z` from the remote `develop` with the next **minor** version (`X.(Y+1).0`), commits the bump as `chore(release): bump version to X.Y.Z` and pushes the branch. `--major` bumps to `(X+1).0.0`; `--version X.Y.Z` uses an explicit version, which must be greater than the current one. Fails if another `release/*` is open on the remote or if the tag for the new version already exists. If the push fails, the local branch is kept.

### `gitflow start hotfix`

Creates `hotfix/X.Y.Z` from the remote `main` with the next **patch** version, commits the bump and pushes the branch. If that version is already taken by a tag or a remote `hotfix/*` branch, it moves on to the next free patch number, so concurrent hotfixes never collide. If the push is rejected because someone created the same branch meanwhile, run the command again.

### `gitflow finish`

On `release/X.Y.Z` or `hotfix/X.Y.Z`: pushes the branch and opens a pull request into `main` titled `chore(release): X.Y.Z`. If a pull request is already open, prints its URL. Without an authenticated `gh`, prints the compare URL (GitHub remotes) or the source and target branches (other hosts) instead. Reminds you to merge with a merge commit, then to run `gitflow tag` and `gitflow sync`.

### `gitflow sync`

Opens the back-merge pull request from `main` into `develop` (or into the open `release/*`, if any), titled `chore(release): back-merge main into <target>`. Prints that nothing needs syncing when the target already contains `main`. Works only with remote refs and never pushes, so it can run from any branch. Same `gh` fallback and merge-commit reminder as `finish`.

### `gitflow tag`

On `main`: reads the version from the version file committed at `HEAD`, creates the annotated tag `<tag_prefix>X.Y.Z` (message `Release X.Y.Z`) and pushes it. Does nothing if the tag already points to `HEAD`; fails if it exists on another commit. Meant to run in CI after a release or hotfix is merged.

### `gitflow status [--fetch]`

Prints where the repository is in the flow: the current branch and its type, any rebase/merge/cherry-pick/revert/bisect in progress, whether the working tree is clean, the version in the working tree, the open `release/*` and `hotfix/*` branches, the versions `start release`, `start release --major` and `start hotfix` would create (computed by the same resolver), the remote, whether `gh` is installed and authenticated, and which commands can run now with the reason when they cannot.

Read-only: never changes the repository, its refs or the remote. It reads only local refs; `--fetch` fetches the remote first (and fails like the other commands when the remote is unreachable). A value that cannot be computed (no or several version files, no remote, `develop` missing on the remote) is shown as `-` with a warning on stderr, and the command still exits `0`. The action hints are advisory: every command checks again when it runs.

### `gitflow worktree add|list|path|remove`

Works on several branches at once, one directory per branch, without ever touching the current working tree (it may be dirty, detached or mid-rebase). See [Worktrees](#worktrees).

- `gitflow worktree add feat|bugfix|chore|docs <name>` fetches, then adds a worktree for `<type>/<name>`: a new branch from the remote `develop` (no upstream, like `start`), the existing local branch, or a local branch tracking the remote one. Running it again on the same worktree does nothing. The path is the last line of stdout, so `cd "$(gitflow worktree add feat x)"` works.
- `gitflow worktree add release [--major | --version X.Y.Z]` and `gitflow worktree add hotfix` follow the rules of `start release|hotfix`, but cut the branch directly into a new worktree: the bump is committed and pushed there. A failure before the push removes the worktree and the branch; a failed push keeps both. `gitflow worktree add release|hotfix <X.Y.Z>` adds a worktree for that existing branch without bumping anything.
- `gitflow worktree list` shows every worktree with its branch, type and state (`clean`, `dirty`, `detached`, `locked`, `prunable`). Never fetches.
- `gitflow worktree path <type> <name>` prints the branch's worktree, or where `add` would put it and exits `1`.
- `gitflow worktree remove <type> <name> [--force] [--delete-branch] [--offline]` removes the worktree only when it has no local changes and every commit of the branch is in the remote `develop` (`main` for release and hotfix), directly or as an equivalent patch, so rebase merges count. Squash merges need `--force`. `--delete-branch` also deletes the local branch; remote branches are never deleted. It refuses the main worktree of a clone, a locked worktree and the one containing the current directory.

`<type> <name>` may also be written `<type>/<name>`.

### `gitflow --version`

Prints the toolkit version.

### Version resolution

The current version is the highest of: the version file on the base branch, tags matching `<tag_prefix>X.Y.Z`, remote `hotfix/X.Y.Z` branches and, for releases only, remote `release/X.Y.Z` branches. A warning is printed when the version file is behind another source. Versions must be plain `X.Y.Z` (no pre-release or build metadata) and are compared numerically.

## Typical cycle

```sh
gitflow start feat login-form        # work and commit
gitflow finish                       # PR feat/login-form -> develop; rebase-merge it
gitflow start release                # release/1.5.0 with the bump commit, pushed
                                     # stabilize: commit fixes directly on release/1.5.0
gitflow finish                       # PR release/1.5.0 -> main; merge it with a merge commit
gitflow tag                          # on main (usually in CI): tags v1.5.0
gitflow sync                         # PR main -> develop; merge it with a merge commit

gitflow start hotfix                 # hotfix/1.5.1 from main, pushed
gitflow finish                       # PR hotfix/1.5.1 -> main; merge commit
gitflow tag                          # v1.5.1
gitflow sync                         # back-merge into develop (or the open release/*)
```

## JSON output

For editors, scripts and AI assistants, `start`, `finish`, `sync`, `tag`, `status` and `worktree` accept `--json` anywhere after the command name. The command then prints exactly one JSON object on stdout and nothing else; every human message (info, warnings, errors, git and gh output) goes to stderr. Without `--json`, output and exit codes are unchanged. `--help` wins over `--json`, and `gitflow help` and `gitflow --version` always print text. The JSON is produced by bash itself: no `jq`, `node` or `python3` is needed.

The document is an envelope:

```json
{"schemaVersion":1,"command":"finish","ok":true,"exitCode":0,"result":{"base":"main","head":"release/1.5.0","mergeMethod":"merge","pushed":true,"pullRequest":null,"compareUrl":"https://github.com/acme/app/compare/main...release/1.5.0?expand=1"},"warnings":["gh is not authenticated; run 'gh auth login' to open pull requests automatically"],"error":null}
```

| Field | Content |
| --- | --- |
| `schemaVersion` | `1` |
| `command` | `start`, `finish`, `sync`, `tag`, `status`, or `worktree add`, `worktree list`, `worktree path`, `worktree remove` |
| `ok` | `true` when the command succeeded |
| `exitCode` | the process exit code: `0`, `1` (failure) or `2` (usage error) |
| `result` | command-specific object (below); on failure it holds the fields already known, e.g. a release branch kept locally after a failed push |
| `warnings` | the warning messages, without the `gitflow: warning: ` prefix |
| `error` | `null`, or `{"message": ...}` with the text printed after `gitflow: error: ` |

Results:

| Command | `result` fields |
| --- | --- |
| `start` | `branch`, `type`, `base` (remote-tracking ref, e.g. `origin/develop`), `pushed`; for `release` and `hotfix` also `version` and `commit` (the bump commit) |
| `finish` | `base` (target branch), `head`, `mergeMethod` (`merge` or `rebase`), `pushed`, `pullRequest` (`{"url", "state": "created" \| "existing"}` or `null`), `compareUrl` (the compare URL printed when `gh` is not available on a GitHub remote, else `null`) |
| `sync` | `base` (target branch), `head`, `mergeMethod` (`merge`), `upToDate`, `pullRequest`, `compareUrl` |
| `tag` | `tag`, `version`, `commit`, `created` and `pushed` (whether this run created and pushed the tag) |
| `status` | `cliVersion`, `repoRoot`, `gitDir`, `gitCommonDir` (absolute paths), `layout` (`kind`: `container` or `clone`, `commonDir`, `worktreeRoot`, `worktreeCount`, and `containerDir` for a container), `branch` (`null` when detached), `branchType` (`feat`, `bugfix`, `chore`, `docs`, `release`, `hotfix`, `main`, `develop`, `other` or `detached`), `operation` (`rebase`, `merge`, `cherry-pick`, `revert`, `bisect` or `null`), `clean`, `config` (`mainBranch`, `developBranch`, `remote`, `tagPrefix`), `version` (`{"current", "file", "adapter"}` or `null`), `openRelease`, `openHotfixes`, `next` (`release`, `majorRelease`, `hotfix`, each `null` when unknown), `remote` (`{"name", "url", "webUrl"}` or `null`), `gh` (`installed`, `authenticated`), `actions` (`startWork`, `startRelease`, `startHotfix`, `finish`, `sync`, `tag`, each `{"available", "reason"}`) |
| `worktree add` | `branch`, `type`, `name`, `path` (absolute), `base` (remote-tracking ref, or `null` when an existing branch was attached), `created` (`false` when the worktree already existed), `bootstrap` (`submodules`, `repoHook`, `userHook`, each `ran`, `skipped`, `untrusted`, `failed` or `none`); for `release` and `hotfix` also `version`, `pushed` and, when a bump was committed, `commit` |
| `worktree list` | `layout` (as in `status`) and `worktrees`: one object per worktree with `path`, `branch` (or `null`), `branchType`, `head`, `main` (main worktree of a clone), `current`, `detached`, `locked` (reason or `false`), `prunable`, `dirty` (`null` when prunable) |
| `worktree path` | `path`, `registered`; exits `0` even when the worktree does not exist |
| `worktree remove` | `branch`, `path`, `branchDeleted` |

Compatibility: within `schemaVersion` 1, fields may be added but are never removed or retyped, so clients must ignore unknown fields. A breaking change bumps `schemaVersion`. If the process is killed, stdout may be empty.

## Editor integration

The **Gitflow Toolkit** extension for VS Code and Cursor (`codibre.gitflow-toolkit`, on the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=codibre.gitflow-toolkit) for VS Code and [Open VSX](https://open-vsx.org/extension/codibre/gitflow-toolkit) for Cursor, VSCodium and other editors) runs these commands from the editor: a Status view with the branch, version and next versions of each repository, an Actions view, a status bar item and palette commands, with confirmation before anything is pushed. It bundles the CLI, so it needs only `git` and `bash`; it is a front end for `--json`, and every flow rule stays in the CLI. See [packages/vscode/README.md](packages/vscode/README.md).

For AI assistants, the **MCP server** [`@codibre/gitflow-toolkit-mcp`](https://www.npmjs.com/package/@codibre/gitflow-toolkit-mcp) ([README](packages/mcp/README.md)) exposes `gitflow_status`, `gitflow_start`, `gitflow_finish`, `gitflow_sync` and `gitflow_tag` as MCP tools (`npx -y @codibre/gitflow-toolkit-mcp`), restricted to the folders it is given, with the tools that push marked as destructive. The extension registers it automatically on VS Code 1.101 or later; [packages/mcp/README.md](packages/mcp/README.md) shows the configuration for Cursor, Claude Code and VS Code without the extension.

## Worktrees

`gitflow worktree` recognizes two layouts:

- **Container**: a bare repository whose directory holds one worktree per branch. The bare repository is usually `<dir>/.bare`, but any name works, also behind a `.git` file containing `gitdir: ./<name>`. Worktrees go to `<dir>/<type>/<name>`. Commands also run from `<dir>` itself (or a directory below it that is not a worktree); there the configuration is read from `.gitflow-toolkit` on the remote `develop` branch, without checking anything out.

  ```sh
  git clone --bare git@github.com:org/repo.git repo/.bare
  git --git-dir=repo/.bare config remote.origin.fetch '+refs/heads/*:refs/remotes/origin/*'
  git --git-dir=repo/.bare fetch origin
  cd repo
  gitflow worktree add feat login-form   # repo/feat/login-form
  ```

- **Clone**: a normal clone. Worktrees go to the sibling directory `<clone>.worktrees/<type>/<name>`, so editors and tools never index one worktree inside another.

### Bootstrap and hooks

After `add`, the new worktree is prepared in three steps; if one fails, the worktree is kept and running the same `add` again resumes:

1. **Submodules** at the commits recorded on the branch (`worktree_submodules=auto|always|never`, default `auto`: only when `.gitmodules` exists).
2. **Repository hook**: `worktree_post_create=scripts/bootstrap` in `.gitflow-toolkit` names an executable file of the branch. It runs only for trusted repositories (`git config gitflow.trustHooks true`, or `--trust-hooks` for one run); otherwise it is skipped with a warning. Like git, the toolkit never runs code from a branch you did not opt in to: trusting a repository runs whatever that file contains on any branch you add a worktree for.
3. **User hook**: `git config --global gitflow.worktreePostCreate 'npm ci'` runs with `bash -c`.

Hooks run in the new worktree with `GITFLOW_WORKTREE_PATH`, `GITFLOW_BRANCH`, `GITFLOW_TYPE`, `GITFLOW_NAME`, `GITFLOW_BASE` (empty when an existing branch was attached) and `GITFLOW_LAYOUT` set; their output goes to stderr. They must be safe to run twice. `--no-bootstrap` skips every step, `--no-hooks` both hooks.

`worktree_root` and `worktree_path` (see [Configuration](#configuration)) change where worktrees go. Repositories that never run `gitflow worktree` see no change; `gitflow status --json` reports the layout in `layout`.

## Configuration

An optional `.gitflow-toolkit` file at the repository root overrides the defaults:

```ini
main_branch=main        # e.g. master
develop_branch=develop
remote=origin
tag_prefix=v            # may be empty for tags like 1.5.0
version_adapter=auto    # auto | node | python | text
version_file=           # optional path relative to the repo root, e.g. packages/app/package.json
worktree_root=          # optional, relative to the container directory or to the clone's parent
worktree_path={type}/{name}   # placeholders {type}, {name}, {branch}
worktree_submodules=auto      # auto | always | never
worktree_post_create=         # optional repository hook, e.g. scripts/bootstrap
```

| Key | Default |
| --- | --- |
| `main_branch` | `main` |
| `develop_branch` | `develop` |
| `remote` | `origin` |
| `tag_prefix` | `v` |
| `version_adapter` | `auto` |
| `version_file` | the adapter's default file at the repo root |
| `worktree_root` | the container directory, or `<clone>.worktrees` next to the clone |
| `worktree_path` | `{type}/{name}` (must contain `{name}` or `{branch}`) |
| `worktree_submodules` | `auto` |
| `worktree_post_create` | none |

The file is parsed as `key=value` data and is never executed. Blank lines and lines starting with `#` are ignored; an inline comment needs whitespace before `#`. Unknown keys, malformed lines and invalid values are errors that name the offending line.

## Version adapters

| Adapter | File | Runtime | Notes |
| --- | --- | --- | --- |
| `node` | `package.json` | `node` | Also updates `package-lock.json` (root `version` and `packages[""].version`) when present. |
| `python` | `pyproject.toml` | `python3` 3.11+ | `[project].version` (PEP 621) or `[tool.poetry].version`; if both exist they must be equal and both are updated. Dynamic versions are not supported. |
| `text` | `VERSION` | none | The file contains only `X.Y.Z`. |

With `version_adapter=auto`, the adapter is detected from the file present at the repository root (`package.json`, `pyproject.toml` or `VERSION`). If several are present, set `version_adapter`. If `version_file` is set, the adapter is inferred from its file name.

Writes are byte-preserving: only the version value changes, keeping formatting, key order, comments, line endings and the presence or absence of the final newline.

## Merge policy

Rebase short-lived branches (`feat/*`, `bugfix/*`, `chore/*`, `docs/*`) into `develop` or `release/*`. Use a merge commit for `release/*` and `hotfix/*` into `main` and for back-merges from `main`, so `main` and `develop` keep a shared history. See [docs/merge-policy.md](docs/merge-policy.md) for the rationale and the GitHub rulesets that enforce it.

Delete `release/*` and `hotfix/*` branches once they are merged (on GitHub, enable "Automatically delete head branches"): the toolkit treats any `release/*` on the remote as an open release. When `gitflow sync` back-merges a hotfix into an open release, the version file conflicts; keep the release's version.

## CI release automation

When a release or hotfix is merged into `main`, the version file changes. Run `gitflow tag` and `gitflow sync` on that push to tag the release and open the back-merge pull request automatically. Both commands are idempotent, so re-running the job is safe. A GitHub Actions workflow (adapt the version file path and your CI):

```yaml
name: release

on:
  push:
    branches: [main]
    paths: [VERSION] # your version file, e.g. package.json

permissions:
  contents: write # push the tag
  pull-requests: write # open the back-merge pull request

concurrency:
  group: release
  cancel-in-progress: false

jobs:
  release:
    runs-on: ubuntu-latest
    env:
      GH_TOKEN: ${{ github.token }}
    steps:
      - uses: actions/checkout@v4
        with:
          ref: main
          fetch-depth: 0 # full history and tags

      - name: Install gitflow-toolkit
        run: |
          curl -fsSL https://raw.githubusercontent.com/codibre/gitflow-toolkit/main/install.sh |
            GITFLOW_VERSION=<tag> bash
          echo "$HOME/.local/bin" >> "$GITHUB_PATH"

      - name: Tag the release and open the back-merge pull request
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          gh auth status
          gitflow tag
          gitflow sync
```

Notes:

- The job needs the version adapter's runtime (`node` or `python3`) when the project uses one.
- On GitHub, allow Actions to create pull requests (Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests").
- Pull requests opened with the default `GITHUB_TOKEN` do not trigger other workflows. Required status checks are still met when your CI runs on pushes to `main`, because the back-merge pull request's head is the commit already checked there. Otherwise use a GitHub App or fine-grained token instead of `github.token`.
- This repository runs the same flow in [.github/workflows/release.yml](.github/workflows/release.yml), using its own `bin/gitflow`.

## Contributing

- Run `make check` before opening a pull request: it runs `shellcheck` on every shell file (`make lint`) and the [bats](https://github.com/bats-core/bats-core) suite (`make test`).
- Shell code must run on bash 3.2. Run the suite under a specific bash with `GITFLOW_TEST_BASH=/bin/bash make test`.
- Write tests first (TDD: red, green, refactor).
- Use [Conventional Commits](https://www.conventionalcommits.org/).
- Start from `develop` (`gitflow start feat <name>`) and open the pull request into `develop`; it is merged with rebase.
- The TypeScript packages under `packages/` (npm workspaces; `packages/client` runs the CLI for the editor integrations, `packages/vscode` is the VS Code / Cursor extension, `packages/mcp` the MCP server) need Node.js 22.12 or later: run `npm ci && npm run build && npm run check` (lint, type-check and [vitest](https://vitest.dev) tests). The CLI itself never needs Node.js.
- The extension's editor-host tests download VS Code and need a display: `xvfb-run -a npm run test:integration -w packages/vscode` on Linux. To try the extension from source, build and press F5 ("Run Extension") with `gitflow` on `PATH` or `gitflow.cliPath` set to this checkout's `bin/gitflow`.
- `npm run package -w packages/vscode` builds the `.vsix` with this checkout's CLI bundled (`scripts/copy-cli.mjs`) and checks its contents (`scripts/check-vsix.mjs`); `xvfb-run -a npm run test:package -w packages/vscode` then installs it in VS Code and runs it without `gitflow` on `PATH`. The marketplace icon `media/icon.png` is rendered from `media/gitflow.svg` by `node packages/vscode/scripts/render-icon.mjs`.
- `npm run package -w packages/mcp` builds the MCP server's npm tarball (the bundled `dist/bin.cjs` and this checkout's CLI) and checks it (`packages/mcp/scripts/check-pack.mjs`).

## Releases

- The CLI is versioned by `VERSION` and tagged `vX.Y.Z` by its own flow: `gitflow start release` or `gitflow start hotfix`, then [release.yml](.github/workflows/release.yml) runs `gitflow tag`, publishes the GitHub Release and runs `gitflow sync` once the branch reaches `main`. Release and hotfix branches bump only `VERSION`: `.gitflow-toolkit` pins `version_adapter=text`, so the root `package.json` is never taken as the version file.
- The GitHub Release `vX.Y.Z` ([scripts/github-release.sh](scripts/github-release.sh)) is titled with the tag, has notes generated by GitHub since the previous `vX.Y.Z` tag, and is marked "Latest" only when it is the highest `vX.Y.Z` tag; package tags never count. An existing release is left unchanged, so re-running the job is safe and completes a run that failed after tagging.
- A manual run (Actions → release → Run workflow, on `main`) also backfills: it creates the missing GitHub Release of every `vX.Y.Z` tag, oldest first, and changes nothing when every tag already has one.
- Each package keeps its own `version` in its `package.json`, bumped in its own pull request into `develop`, and is tagged `<package>-vX.Y.Z` (e.g. `vscode-v1.0.0`, `mcp-v1.0.0`) on a `main` commit by a maintainer. The CLI's version resolution and `install.sh` ignore these tags.
- Each package declares the oldest CLI it supports in `gitflowToolkit.minCliVersion`; the client refuses an older CLI at runtime.

Publishing the VS Code extension ([publish-vscode.yml](.github/workflows/publish-vscode.yml)):

1. Bump `version` in `packages/vscode/package.json` and add a `packages/vscode/CHANGELOG.md` entry in a pull request into `develop`; it reaches `main` with the next CLI release or hotfix.
2. On `main`, tag that commit and push the tag: `git tag vscode-vX.Y.Z <commit> && git push origin vscode-vX.Y.Z`.
3. The workflow checks that `X.Y.Z` is the package version, that the commit is on `main` and that the bundled CLI (`VERSION` of that commit) is at least `minCliVersion`; it then runs the package checks, builds the `.vsix` once and publishes that file to the Visual Studio Marketplace (`vsce`) and Open VSX (`ovsx`), and attaches it to a GitHub release `vscode-vX.Y.Z` (not marked as latest). Re-running it skips what is already published.
4. A manual run (Actions → publish-vscode → Run workflow) with `publish` unchecked is a dry run from any branch: it builds the `.vsix` and uploads it as a workflow artifact only.

The publish job runs in the GitHub Environment `marketplaces` (Settings → Environments; restrict it to `vscode-v*` tags and add required reviewers), which holds two secrets:

| Secret | What |
| --- | --- |
| `VSCE_PAT` | Azure DevOps personal access token with the **Marketplace → Manage** scope, from an account that is a member of the `codibre` publisher on the Visual Studio Marketplace |
| `OVSX_PAT` | Open VSX access token of an account that owns or is a member of the `codibre` namespace (create it with `npx ovsx create-namespace codibre` once, after signing the Eclipse publisher agreement) |

A missing secret fails its step with a message naming it; the other marketplace is still attempted.

Publishing the MCP server ([publish-mcp.yml](.github/workflows/publish-mcp.yml)) follows the same steps with `packages/mcp/package.json`, `packages/mcp/CHANGELOG.md` and `mcp-vX.Y.Z` tags: the workflow runs the same checks, builds the npm tarball once (`npm run package -w packages/mcp`: the bundled server and this commit's CLI), runs `npm publish --dry-run`, then publishes that tarball to npm with provenance (`npm publish --access public --provenance`) and attaches it to a GitHub release `mcp-vX.Y.Z` (not marked as latest). A manual run with `publish` unchecked is a dry run. The publish job runs in the GitHub Environment `npm` (restrict it to `mcp-v*` tags and add required reviewers), which holds one secret:

| Secret | What |
| --- | --- |
| `NPM_TOKEN` | npm granular access token with read and write access to `@codibre/gitflow-toolkit-mcp` (or the `@codibre` scope), from an account that may publish to the `codibre` npm organization; the first publish of a new package needs a token allowed to create packages in the scope |

A missing `NPM_TOKEN` fails the publish step naming it.

## License

[MIT](LICENSE)
