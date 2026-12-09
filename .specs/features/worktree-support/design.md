# Worktree Support Design

**Spec**: `spec.md` (same folder)
**Status**: Approved (2026-12-09). Slices A (CLI core), B (versioned branches, bootstrap, removal) and C (extension); see `tasks.md`.

---

## Decisions

### D1: Shape — a native, optional `gitflow worktree` command

Three shapes were considered:

| Option | Pros | Cons |
| --- | --- | --- |
| **A. Native command `gitflow worktree add\|list\|path\|remove`** (chosen) | One new file under `lib/commands/` (AD-010 autoload); reuses `start` internals (validation, preflight, version resolution, adapter, rollback) directly; pure git + bash, so the "only git and bash" promise holds; zero effect on repos that never call it. | Grows the core surface; the toolkit now has opinions about directory layout (mitigated by configuration). |
| B. `--worktree` flag on `gitflow start` | No new command for the most common case. | Still needs a home for `list`, `path`, `remove` and resume; mixes two behaviors (in-place vs. new directory) in one function; `start` rejects existing branches (START-05) while worktree users often attach existing ones. |
| C. Extension mechanism (`gitflow-<name>` executables on `PATH`, git-style) with worktree support as an external extension | Keeps the core small; enables third-party extensions. | An external extension cannot call `start` internals: it must shell out to `gitflow start`, which checks out the new branch in place — exactly the throwaway-worktree workaround this feature removes. It would need a stable internal API (or new `start` flags such as `--no-checkout`), versioning between core and extension, and discovery/security rules. Large cost for one consumer. |

**Choice: A.** Worktrees are plain git (no extra runtime), they are a common way to work with git-flow's parallel branches, and the hard part (release/hotfix creation without touching the current tree) needs the core's internals. Option B can be added later as a thin alias (open question Q3). Option C is orthogonal and recorded as a deferred idea; if it is ever built, `worktree` stays built-in.

**"Optional" means**: no new required dependency, no behavior change in other commands, all new configuration keys optional with defaults, and the command can be ignored entirely.

### D2: Refactor `start` into "create" and "check out" steps

`start_work_branch` and `start_versioned_branch` currently do `git switch -c` in the current tree. They are split so that the branch creation and bump logic receive a *checkout strategy*:

- `in_place` (current behavior of `gitflow start`): `git switch --no-track -c <branch> <base>`; rollback = `start_abandon_branch`.
- `new_worktree <path>`: `git worktree add --no-track -b <branch> <path> <base>`; the adapter `set`, the commit and the push then run with `<path>` as the working directory (subshell `cd`); rollback = `git worktree remove --force <path>` + `git branch -D <branch>`.

The precondition set is split too: `start_preflight` keeps `config_load`, `git_assert_repo`, `git_assert_remote`, `git_assert_clean`, `git_fetch` for `start`; worktree commands use a lighter preflight without `git_assert_clean` and without the detached/in-progress checks on the current tree (spec edge case), because they never touch it.

No behavior of `gitflow start` changes; all cli-core tests must pass unchanged.

### D3: Layout detection

```
common_dir = git rev-parse --path-format=absolute --git-common-dir
is_bare    = git --git-dir="$common_dir" config --bool core.bare
container layout: is_bare = true  → anchor = dirname(common_dir), default root = anchor
clone layout:     is_bare = false → main worktree = dirname(common_dir) (common_dir is <clone>/.git)
                                    anchor = dirname(main worktree)
                                    default root = <anchor>/<basename(main worktree)>.worktrees
worktree path = <root>/<expand(worktree_path)>
```

`--path-format=absolute` needs git 2.31; the README requires 2.30+. Either raise the minimum to 2.31 or resolve relative paths with `cd -P … && pwd` (no `realpath`/`readlink -f`, bash 3.2 and macOS-safe). Proposed: `cd -P`, no minimum change.

The directory name `.bare` is **not** required: any bare common dir whose parent holds the worktrees is a container. This also covers containers that use a `.git` file pointing at the bare directory.

All operations on the shared repository go through `git --git-dir="$common_dir"` (works with `safe.bareRepository=explicit`); operations on a worktree use `git -C "<path>"`.

**From the container directory (WT-LAY-08).** `git rev-parse` fails there unless a `.git` file points at the bare repository, so detection runs before any `git_assert_repo`:

```
if git rev-parse --is-inside-work-tree succeeds → normal detection above
else for dir in $PWD and each ancestor (stop at /):
       for cand in "$dir/.bare" "$dir/.git":
         if [ -e cand ] && git --git-dir="$cand" rev-parse --is-bare-repository = true
           → common_dir = resolved git dir of cand, layout = container, container_dir = dir
     none found → die "not inside a git work tree"
```

A `.git` *file* (`gitdir: ./.bare`) is resolved by git itself, so both spellings land on the same common dir. The search stops at the first hit; a container nested inside another work tree is not supported.

**Configuration from the container directory (WT-LAY-09).** There is no checked-out `.gitflow-toolkit`. The parser is split into `config_parse <label>` (reads key=value lines from stdin, unchanged validation) and two front ends: `config_load [file]` (today's behavior, `config_parse <"$file"`) and `config_load_ref <common_dir>` which feeds `git --git-dir="$common_dir" show <ref>:.gitflow-toolkit` for `refs/remotes/origin/develop`, then `refs/heads/develop`, else keeps the defaults and warns. The labels in error messages become `<ref>:.gitflow-toolkit:<line>`. The blob is data; nothing is checked out or executed (CONF-04). If the blob itself names another `remote`/`develop_branch`, no second read happens (documented limitation; the values still apply to everything after loading).

### D4: Bootstrap pipeline and hook trust model

Order after the worktree exists (and, for release/hotfix, after the push):

1. Submodules (`worktree_submodules`, default `auto`): `git -C <path> submodule update --init --recursive`.
2. Repository hook (`worktree_post_create` in `.gitflow-toolkit`), only if trusted.
3. User hook (`git config gitflow.worktreePostCreate`).

**Trust model.** A repository hook is code from the branch being checked out — possibly a colleague's branch fetched from the remote. Git itself never runs repository-provided hooks for this reason. The toolkit follows the same line:

- `.gitflow-toolkit` stays data; it only *names* a hook path.
- Repository hooks run only when the user opted in: `gitflow.trustHooks=true` in the repository's local git config (`git config gitflow.trustHooks true`, not committable) or the user's global config, or `--trust-hooks` for one run. Otherwise the toolkit prints the hook it skipped and the command to trust the repository, and exits zero (the worktree is usable; the user can run the hook by hand).
- User hooks live in the user's own git config, so they are trusted like any alias.
- Hooks get a fixed, documented environment (spec WT-HOOK-04) and no arguments, so nothing user-controlled is interpolated into a shell string by the toolkit.
- Documentation must state: trusting a repository means running whatever the hook file contains on any branch you create a worktree for.

Typical hook contents are left entirely to the project (for example `npm ci`, `pip install -e .`, `bundle install`, `make deps`, copying an env template).

### D5: Resumability without state files

Resume is derived from git, not from a marker file: if the target path is a registered worktree on the expected branch, creation is skipped and the bootstrap reruns (spec WT-RES-02). This keeps the feature stateless and makes "run the same command again" the single recovery instruction. Consequence: bootstrap steps must be idempotent (submodule update is; hooks are documented as required to be).

For release/hotfix, "resume" after a successful push means attaching to the existing branch (`worktree add release <X.Y.Z>`), never a second bump; the failure message prints that exact command.

### D6: Integration check for removal

`git branch -d` only knows ancestry, which fails for rebase merges (the merge policy uses rebase for work branches, AD-001). The check is:

```
fetch (unless --offline)
target = <remote>/<develop>  for feat|bugfix|chore|docs
         <remote>/<main>     for release|hotfix
integrated = git merge-base --is-ancestor <branch> <target>
             || every line of `git cherry <target> <branch>` starts with '-'
```

Squash merges are not detected (open question Q6); `--force` is the escape hatch. Branch deletion uses `git branch -D` only after this check passed, because `-d` would reject rebase-merged branches.

### D7: `--json` is the only machine-readable contract (Q9)

Every `gitflow worktree` subcommand reuses the AD-013 envelope (`lib/json.sh`): `command` is `worktree <subcommand>`, fields of `result` are listed in WT-JSON. No tab-separated `--porcelain` format is offered: the extension and the MCP server already consume `--json`, the envelope carries warnings and partial results on failure, and only fields can be added within `schemaVersion` 1. Progress messages and hook output go to stderr in both modes; in JSON mode hook stdout is redirected to stderr so it never corrupts fd 3.

`worktree path --json` exits zero with `registered: false` instead of exit 1: the envelope already says it, and a non-zero exit would make the client raise.

### D8: `status` reports the layout (WT-STAT)

`status` adds `result.layout = {kind, commonDir, worktreeRoot, worktreeCount}` using the same `lib/worktree.sh` functions as the command. `worktreeCount` comes from `git worktree list --porcelain` (one cheap local call; git's own porcelain, parsed internally). Additive in schema v1; the client type gains an optional field so older CLIs still parse.

### D9: Extension architecture (slice C)

```
probe(folder):
  status --json            → ok: kind = layout.kind == container || worktreeCount > 1 ? worktree : repository
  error "not inside a git work tree"
                           → worktree list --json → ok: kind = container
                           → error: ignored folder
```

- **Client** (`packages/client`): `worktreeList`, `worktreeAdd`, `worktreePath`, `worktreeRemove` methods and their result types, mirroring `status`/`start`.
- **Registry**: `RepositoryRegistry` keeps one entry per *status root* (a worktree) as today, plus a `WorktreeGroup` per `commonDir` that owns the list result and the folders mapped to it (container folders and worktree folders). A container folder contributes no status root of its own; its worktrees become status roots, loaded lazily.
- **Views**: a new `gitflow.worktrees` tree view (visible when the context key `gitflow.hasWorktrees` is true); the Status view shows a container node whose children are its worktrees' status trees.
- **Start routing**: `commands/start.ts` asks the registry for the target's kind; `worktree`/`container` → `worktreeAdd`, `repository` → `start` (WT-XSTART-01/02). The prompts are shared.
- **After create**: `gitflow.worktree.openAfterCreate` (`ask|newWindow|addToWorkspace|none`) → `vscode.openFolder` with `forceNewWindow` or `workspace.updateWorkspaceFolders`.
- **Watching**: with the Git extension, `onDidOpenRepository`/`onDidCloseRepository` already signal new worktrees opened by it; in every mode a file watcher on `<commonDir>/worktrees/*` (create/delete) refreshes the group list.
- **Locks**: mutating commands lock per `commonDir` for `worktree add|remove` (they change the shared repository) and per status root for the rest, so two starts in the same container cannot race.

---

## Architecture Overview

```mermaid
graph TD
    CLI[bin/gitflow] --> WT[lib/commands/worktree.sh]
    CLI --> START[lib/commands/start.sh]

    WT --> WTLIB[lib/worktree.sh<br/>layout, path template, registry, bootstrap, hooks]
    WT --> START_CORE[start internals<br/>validation, preflight, versioned branch]
    START --> START_CORE

    START_CORE --> RESOLVE[lib/resolve.sh]
    START_CORE --> ADAPTER[lib/adapter.sh]
    START_CORE --> GIT[lib/git.sh]
    WTLIB --> GIT
    ALL[every module] -.-> CORE[lib/core.sh + lib/config.sh]
```

Flow of `gitflow worktree add release`:

```mermaid
sequenceDiagram
    participant U as User
    participant W as worktree.sh
    participant S as start internals
    participant L as worktree lib
    participant G as git
    U->>W: gitflow worktree add release
    W->>S: light preflight (config, repo, remote, fetch)
    W->>S: no open release/*, resolve_next minor
    S-->>W: 1.5.0
    W->>L: path for release/1.5.0 (layout + template), assert free
    W->>G: worktree add --no-track -b release/1.5.0 <path> <remote>/develop
    W->>S: in <path>: adapter set, commit bump, push
    alt failure before push
        W->>G: worktree remove --force <path>; branch -D release/1.5.0
    end
    W->>L: bootstrap(path): submodules, repo hook (if trusted), user hook
    W-->>U: <path>
```

---

## Code Reuse Analysis

| Existing | Reuse |
| --- | --- |
| `start_valid_name`, `START_TYPES` | Type/name validation for `worktree add` (WT-ADD-03) |
| `start_preflight` | Split into a shared part and the clean-tree part (D2) |
| `start_assert_no_open_release`, `resolve_next`, `adapter_detect`, `adapter_set` | Unchanged, called with the new worktree as cwd |
| `start_versioned_branch` | Parameterized with a checkout strategy (D2) |
| `start_remote_has_branch` | Hotfix push-race handling (HOT-03) |
| `config_load`, `config_set` | New keys added to the same parser and validation style |
| `git_remote_branch_exists`, `git_local_branch_exists`, `git_fetch` | Branch existence and fetch; need a `--git-dir` aware variant or must run from a worktree (they do, by construction) |
| `die`, `usage_error`, `warn`, `info` | Messages and exit codes |
| `test/helpers/common.bash` scenario builder | Extended with a container builder (bare local + worktrees) |

---

## Components

### lib/commands/worktree.sh

- **Purpose**: Parse `gitflow worktree <subcommand> …` and dispatch.
- **Interfaces**:
  - `gitflow worktree add feat|bugfix|chore|docs <name> [--no-bootstrap] [--trust-hooks|--no-hooks] [--fix-refspec]`
  - `gitflow worktree add release [--major | --version X.Y.Z] [options]` — new release
  - `gitflow worktree add release|hotfix <X.Y.Z> [options]` — attach existing
  - `gitflow worktree add hotfix [options]` — new hotfix
  - `gitflow worktree list`
  - `gitflow worktree path <type> <name>`
  - `gitflow worktree remove <type> <name> [--force] [--delete-branch] [--offline]`
  - `gitflow worktree clone <url> [<dir>]` (P3)
- **Notes**: every subcommand accepts `--json` (D7). `<type> <name>` also accepted as one `<type>/<name>` argument for copy-paste from branch names. Last stdout line of `add` is the absolute path (WT-ADD-09); progress goes to stderr.

### lib/worktree.sh

- **Purpose**: Layout and path logic, registry queries, bootstrap.
- **Interfaces**:
  - `wt_common_dir`, `wt_layout` (`container|clone`), `wt_root`
  - `wt_expand_template <type> <name>` — replaces `{type}`, `{name}`, `{branch}`; pure string ops (bash 3.2: no `${var//}` pitfalls with braces — use a loop over the template)
  - `wt_registered <abs-path>` → prints branch or `detached`; parses `git worktree list --porcelain`, splitting records on blank lines (bash 3.2 `while read`, no `mapfile`)
  - `wt_branch_worktree <branch>` → path if checked out anywhere
  - `wt_assert_refspec` (WT-REF)
  - `wt_bootstrap <path> <branch> <type> <name> <base>` — submodules, hooks; on failure prints resume/remove hints (WT-RES-01)
  - `wt_integrated <branch> <target>` (D6)
- **Notes**: Path comparison after `cd -P … && pwd` on both sides (macOS `/var` → `/private/var`, lesson L-001). On Git Bash, compare the form git prints (`git worktree list` uses forward-slash Windows paths such as `C:/…`); normalize with `cd -P && pwd -W` when available, otherwise `pwd`.

### Configuration additions (`.gitflow-toolkit`)

| Key | Default | Validation |
| --- | --- | --- |
| `worktree_root` | layout default (D3) | relative path, no `..`, not absolute |
| `worktree_path` | `{type}/{name}` | relative, no `..`, only known placeholders, must contain `{name}` or `{branch}` |
| `worktree_submodules` | `auto` | `auto\|always\|never` |
| `worktree_post_create` | empty | relative path, no `..` |

User/local git config (never committed by the toolkit):

| Key | Meaning |
| --- | --- |
| `gitflow.worktreePostCreate` | User hook command, run with `bash -c` |
| `gitflow.trustHooks` | `true` allows the repository hook |

Machine-readable output: `--json` only (D7, WT-JSON).

Extension settings (slice C):

| Setting | Default | Meaning |
| --- | --- | --- |
| `gitflow.worktree.openAfterCreate` | `ask` | `ask`, `newWindow`, `addToWorkspace` or `none` after `worktree add` |

---

## Error Handling Strategy

| Scenario | Handling | User impact |
| --- | --- | --- |
| Invalid type/name/config | `usage_error`/`die` before any git mutation | Nothing changed |
| Target path exists, not a worktree | `die` naming the path | Nothing changed |
| Branch checked out elsewhere | `die` naming that worktree | Nothing changed |
| Fetch fails | `die` (no stale bases), except `remove --offline` | Nothing changed |
| Missing fetch refspec in a container | `die` with fix command, or fix with `--fix-refspec` | Explicit, one-time fix |
| Release/hotfix failure before push | Remove the worktree and delete the branch | Repository as before |
| Push failure | Keep worktree and branch (REL-06/HOT-03) | User retries push |
| Submodule or hook failure | Keep worktree, exit non-zero, print resume and remove commands | Rerun the same command |
| Untrusted repository hook | Skip, print how to trust, exit zero | Worktree usable; bootstrap partial |
| Remove with risk of loss | Refuse unless `--force` | Nothing deleted |

---

## Compatibility

- **bash 3.2** (AD-005): no associative arrays, `mapfile`, `${var,,}`, namerefs or `inherit_errexit`; careful with empty arrays under `set -u`; parsing of `git worktree list --porcelain` with `while IFS= read -r`.
- **git**: `worktree add/remove/list --porcelain` exist since 2.17; `submodule update` inside linked worktrees works on 2.30+; check `worktree list --porcelain` `prunable` field (2.31+) and fall back to testing the directory.
- **Windows (Git Bash)**: path normalization (above); `core.longpaths` advice on path-length errors; hooks must be executable in git's index (`git update-index --chmod=+x`) since the file mode is not available from the file system — the repository hook is executed through `bash <path>` when the file has no executable bit on Windows.
- **macOS**: symlinked temp paths (L-001); no `realpath`, no `readlink -f`.

---

## Testing Strategy

Follows `.specs/codebase/TESTING.md`.

- **Scenario builder**: extend `test/helpers/common.bash` with `make_container` (bare "origin", bare local clone with the fetch refspec, develop worktree) and reuse the existing clone builder for the clone layout.
- **Unit**: template expansion, config keys, porcelain parsing (fed with captured `git worktree list --porcelain` output, including prunable/locked/detached records).
- **Integration**: one bats file per story (see spec traceability); hooks are test scripts written into the fixture repo; trust tested through `GIT_CONFIG_GLOBAL` pointing to a temp file (already used by the suite).
- **Regression**: the full cli-core suite must pass unchanged after the D2 refactor; run it first.
- **e2e**: the worktree-only cycle from the spec success criteria.
- **Platforms**: Linux and macOS `/bin/bash` in CI; Windows Git Bash as a manual smoke check until a Windows CI job exists (or add `windows-latest` as an informative job, like macOS in AD-011).

---

## Extension components (slice C)

| Module | Change |
| --- | --- |
| `packages/client/src/types.ts`, `client.ts` | Worktree result types and methods; optional `layout` in `StatusResult` |
| `packages/vscode/src/layout.ts` (new) | Folder probe and classification (D9) |
| `packages/vscode/src/repositories.ts` | Worktree groups keyed by `commonDir`; lazy status roots for container folders |
| `packages/vscode/src/views/worktreesTree.ts` (new) | Worktrees view |
| `packages/vscode/src/commands/start.ts` | Route to `worktreeAdd` in worktree layouts |
| `packages/vscode/src/commands/worktree.ts` (new) | add, open, add to workspace, reveal, remove |
| `packages/vscode/src/gitWatcher.ts` | Watch `<commonDir>/worktrees` |
| `packages/vscode/package.json` | View, commands, menus, setting, `viewsWelcome` text mentioning containers |

## Tech Decisions Summary

| Decision | Choice | Rationale |
| --- | --- | --- |
| Shape | Native optional command | Reuses start internals, keeps git+bash only (D1) |
| Release/hotfix in a worktree | Create the branch directly in the new worktree | No temporary worktree/branch, current tree untouched (D2) |
| Layout | Detected from `core.bare` of the common dir; path template | Works for containers and clones (D3) |
| Bootstrap | Submodules + hooks, no built-in package manager | Language-agnostic (D4) |
| Hook trust | Repository hooks need explicit local opt-in | Same stance as git hooks (D4) |
| Resume | Derived from `git worktree list` | Stateless; "run it again" (D5) |
| Removal | Ancestry or patch equivalence, `--force` otherwise | Works with the rebase merge policy (D6) |
| Container directory | Detected by `.bare`/`.git` bare repo in cwd or ancestors; config read from the develop blob | The extension can open containers (D3) |
| Machine-readable output | `--json` only | One contract for extension, MCP and scripts (D7) |
| Layout in status | Additive `layout` field | Classification without a second process (D8) |
| Extension starts | Always a worktree in worktree layouts, unchanged in plain repositories | Long-lived worktrees are never switched; no change for non-users (D9) |
