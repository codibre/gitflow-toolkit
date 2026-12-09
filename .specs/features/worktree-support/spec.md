# Worktree Support Specification

**Status**: Scheduled — Milestone 4, delivered in three slices (A: CLI core, B: versioned branches and bootstrap, C: editor extension). See `tasks.md`.
**Depends on**: `cli-core` and `ide-integration` (implemented).
**Design**: `design.md` (same folder).

## Problem Statement

Many developers work on several branches at once with `git worktree`: one directory per branch, so switching tasks never needs a stash, a rebuild of the current checkout, or a clean working tree. Two setups are common:

- the *container* layout: a bare repository (usually `<container>/.bare`) and one worktree per branch under `<container>/<type>/<name>`; the container directory itself is not a work tree;
- the *clone* layout: a normal clone, with extra worktrees in a sibling directory.

Today `gitflow start` always switches the **current** working tree to the new branch and requires it to be clean. Teams that use worktrees end up writing their own wrapper scripts that repeat the toolkit's rules (accepted types, name pattern, remote base, release/hotfix versioning) and add their own bootstrap steps (submodules, dependency install). For release and hotfix they must even run `gitflow start` inside a throwaway worktree, because the CLI checks out the new branch where it runs. Every wrapper drifts from the toolkit and from each other.

The editor extension has the same blind spot: it probes each workspace folder with `gitflow status`, which requires a work tree. Opening a container directory shows "No git repository found", and opening one worktree shows nothing about its siblings.

This feature adds an optional `gitflow worktree` command that creates, lists, locates and removes one worktree per git-flow branch, using the same rules, bases and version resolution as `gitflow start`, with a generic and opt-in bootstrap (submodules and a user-defined post-create hook). The extension recognizes whether a folder is a plain repository, a worktree, or a container, and works with worktrees natively.

## Goals

- [ ] `gitflow worktree add` creates a worktree for any git-flow branch type with the same base, naming and version rules as `gitflow start`, without touching the current working tree.
- [ ] Works with both the container layout (with or without a `.bare` directory name) and the clone layout; the path of each worktree follows a configurable template.
- [ ] Every worktree command also runs from the container directory, which is not a work tree.
- [ ] Release and hotfix worktrees are created by the toolkit itself (bump commit and push happen inside the new worktree), with no temporary worktree or branch.
- [ ] Bootstrap is generic: submodules are initialized at the branch's gitlinks when present, and any other step (dependency install, code generation) comes from a hook the user or the repository defines. No package manager is ever hard-coded.
- [ ] Creation is resumable and removal is safe by default.
- [ ] Every subcommand has a `--json` mode on the AD-013 envelope; it is the only machine-readable contract.
- [ ] The extension classifies each workspace folder (repository, worktree, container), lists worktrees, and in worktree layouts creates a worktree on every start.
- [ ] The core promise holds: only `git` and `bash` (3.2+) are required; repositories that never use worktrees see no change.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Changing the default behavior of `gitflow start` | `start` keeps checking out in the current worktree; worktrees are opt-in through `gitflow worktree add` (Q3). |
| Hard-coded bootstrap steps (dependency install, builds, env files) | Ecosystem-specific; delegated to hooks. |
| Removing remote branches | The toolkit never deletes remote state; branch deletion after merge belongs to the host. |
| A generic plugin / extension mechanism (`gitflow-<name>` on `PATH`) | Orthogonal feature; evaluated in `design.md` and left as a deferred idea. |
| Changing the shell's current directory | A child process cannot; `gitflow worktree path` prints the path for `cd "$(...)"`. |
| A tab-separated `--porcelain` output | `--json` is the single machine-readable contract (decision WT-D7). |
| Moving or renaming worktrees | `git worktree move` already covers it. |
| Scanning a workspace folder that contains several containers or repositories (e.g. opening `~/workspace`) | The extension classifies each workspace folder itself, as today; multi-root workspaces cover the case. |
| MCP tools for worktrees | Deferred; the MCP server can wrap the same `--json` commands later. |

---

## User Stories

### P1: Create a worktree for a work branch ⭐ MVP — slice A

**User Story**: As a developer, I want `gitflow worktree add <type> <name>` to create `<type>/<name>` from the right base in its own directory, so that I can start a task without touching the branch I am working on.

**Why P1**: It is the core operation and the most frequent one.

**Acceptance Criteria**:

1. WHEN I run `gitflow worktree add feat <name>` and the branch does not exist locally or on the remote THEN the system SHALL fetch the remote, create `feat/<name>` from the remote-tracking develop branch (no upstream, as `gitflow start`), and add a worktree for it at the path given by the path template (WT-LAY).
2. WHEN `<type>` is `bugfix`, `chore` or `docs` THEN the system SHALL behave as in (1) with that prefix.
3. WHEN `<type>` or `<name>` is invalid THEN the system SHALL apply the same validation and messages as START-03/START-04 and create nothing.
4. WHEN the branch already exists locally and is not checked out in another worktree THEN the system SHALL add a worktree for the existing branch without changing it.
5. WHEN the branch exists only on the remote THEN the system SHALL create a local branch tracking `<remote>/<branch>` and add a worktree for it.
6. WHEN the branch is already checked out in another worktree THEN the system SHALL exit non-zero naming that worktree's path.
7. WHEN the target path exists and is not a registered worktree of this repository THEN the system SHALL exit non-zero naming the path and create nothing.
8. The system SHALL NOT require the current working tree to be clean and SHALL NOT change its branch, index or files.
9. WHEN the worktree is ready THEN the system SHALL print its absolute path as the last line of standard output (human mode) or as `result.path` (`--json`).

**Independent Test**: In a temp container (bare remote + bare local + develop worktree), with uncommitted changes in the develop worktree, run `gitflow worktree add feat login-form`; assert `<container>/feat/login-form` is a worktree on `feat/login-form` whose parent is `origin/develop`, and the develop worktree is unchanged.

---

### P1: Layout detection and path template ⭐ MVP — slice A

**User Story**: As a developer, I want worktrees placed in a predictable directory whether my repository is a container or a normal clone, and I want the commands to work from the container directory too, so that my tools and scripts can find them.

**Why P1**: Without a predictable path, every other story is unusable; without the container directory, the extension cannot recognize the most common worktree setup.

**Acceptance Criteria**:

1. WHEN the repository's common git directory is a bare repository THEN the system SHALL use the *container* layout, whose worktree root is the directory containing the common git directory. The name `.bare` SHALL NOT be required.
2. WHEN the common git directory belongs to a non-bare clone THEN the system SHALL use the *clone* layout, whose default worktree root is a sibling directory `<clone-dir>.worktrees` next to the main worktree.
3. WHEN `worktree_root` is configured THEN the system SHALL use it, resolved relative to the layout's default anchor (container directory, or the main worktree's parent directory).
4. The worktree path SHALL be `<worktree root>/<worktree_path>`, where `worktree_path` defaults to `{type}/{name}` and supports the placeholders `{type}`, `{name}` and `{branch}` (`{branch}` keeps the slash).
5. WHEN `worktree_root` or `worktree_path` is absolute, contains `..`, or `worktree_path` contains neither `{name}` nor `{branch}` THEN configuration loading SHALL fail naming the line (as CONF-03).
6. WHEN the command runs from any worktree of the repository (main, linked, or a worktree of a container) or from the container directory THEN the computed paths SHALL be the same.
7. The system SHALL address the shared repository with `git --git-dir=<common dir>` so that it works when `safe.bareRepository=explicit` is set.
8. WHEN the current directory is not inside a work tree THEN the system SHALL look for a container in it and in its ancestors: the nearest directory that has a `.bare` directory, or a `.git` file or directory, that is a bare repository. WHEN one is found THEN every `gitflow worktree` subcommand SHALL run against it; otherwise the system SHALL exit 1 with the existing "not inside a git work tree" error.
9. WHEN running from the container directory THEN the configuration SHALL be read as data from the blob `<remote>/<develop>:.gitflow-toolkit` (defaults `origin` and `develop`), else from the local `develop` branch, else the defaults apply with a warning. It SHALL never be checked out or executed.

**Independent Test**: Run `gitflow worktree path feat x` from the develop worktree, from a linked worktree, from the container directory and from `<container>/feat` (not a worktree) of the same container, and from a normal clone with and without `worktree_root`; compare against expected paths. Repeat the container case with the bare directory named `repo.git` and a `.git` file pointing to it.

---

### P1: Layout in `gitflow status` ⭐ MVP — slice A

**User Story**: As an integration (the extension), I want `gitflow status --json` to say which layout the repository uses, so that I can tell a plain repository from a worktree without another process.

**Acceptance Criteria**:

1. `gitflow status --json` SHALL add `result.layout` with `kind` (`container` or `clone`), `commonDir`, `worktreeRoot` (absolute, after configuration), `worktreeCount` (registered worktrees, including the main one; a container's bare repository is not counted) and, for a container, `containerDir`. This is an additive change within `schemaVersion` 1 (AD-013).
2. The human output of `status` SHALL show the layout on one line only when `kind` is `container` or `worktreeCount` is greater than 1.
3. `status` run from the container directory SHALL keep failing as STAT-06; the extension uses `gitflow worktree list --json` there (WT-EXT-01).

**Independent Test**: Snapshot `status --json` in a plain clone (`clone`, 1), a clone with one extra worktree (`clone`, 2) and a container worktree (`container`).

---

### P1: Machine-readable output ⭐ MVP — slices A and B

**User Story**: As an integration (the extension, scripts), I want every `gitflow worktree` subcommand to accept `--json`, so that I never parse human text.

**Acceptance Criteria**:

1. Every subcommand SHALL accept `--json` and then print exactly one AD-013 envelope with `command` = `worktree <subcommand>`.
2. `worktree list --json` SHALL return `result.layout` (as WT-STAT-01) and `result.worktrees`: one object per registered worktree with `path`, `branch` (or `null`), `branchType` (as STAT-02), `head`, `main` (the main worktree of a clone), `current` (contains the current directory), `detached`, `locked` (reason string or `false`), `prunable`, and `dirty` (`null` when prunable).
3. `worktree add --json` SHALL return `path`, `branch`, `type`, `name`, `base` (or `null` when attaching), `created` (`false` when resuming), `version` and `pushed` (release/hotfix only), and `bootstrap` (`{submodules, repoHook, userHook}`, each `ran`, `skipped`, `untrusted`, `failed` or `none`). On a bootstrap failure the partial result SHALL still include `path`.
4. `worktree path --json` SHALL exit zero and return `path` and `registered` (boolean); human mode keeps exit status 1 for a missing worktree (WT-PATH-02).
5. `worktree remove --json` SHALL return `path`, `branch` and `branchDeleted`.

**Independent Test**: Validate each envelope against the TypeScript client's types in the client test suite.

---

### P1: Create a release or hotfix worktree ⭐ MVP — slice B

**User Story**: As a release manager, I want `gitflow worktree add release` and `gitflow worktree add hotfix` to cut the versioned branch directly into a new worktree, so that I never need a throwaway worktree to run `gitflow start`.

**Why P1**: This is where wrapper scripts are most fragile today (the CLI checks out the new branch in place, commits and pushes).

**Acceptance Criteria**:

1. WHEN I run `gitflow worktree add release [--major | --version X.Y.Z]` THEN the system SHALL apply every precondition and version rule of `gitflow start release` (REL-01..05, VER-01..04), create `release/<version>` from the remote-tracking develop branch in a new worktree at the templated path, commit the bump inside that worktree and push the branch.
2. WHEN I run `gitflow worktree add hotfix` THEN the system SHALL apply the rules of `gitflow start hotfix` (HOT-01..04) the same way, from the remote-tracking main branch.
3. WHEN any step before the push fails THEN the system SHALL remove the new worktree and delete the new local branch, leaving the repository as it was.
4. WHEN the push fails THEN the system SHALL keep the worktree and the local branch and report the failure as REL-06 / HOT-03 do.
5. WHEN I run `gitflow worktree add release <X.Y.Z>` or `gitflow worktree add hotfix <X.Y.Z>` THEN the system SHALL add a worktree for that **existing** versioned branch (local or remote) and SHALL NOT bump or push anything; WHEN the branch does not exist THEN it SHALL exit non-zero suggesting the form without a version.
6. The current working tree SHALL never be switched, even transiently.

**Independent Test**: In a container at version `1.4.2`, run `gitflow worktree add release` from the container directory; assert `release/1.5.0` exists on the remote with exactly one bump commit over `develop`, a worktree for it exists at `<container>/release/1.5.0`, and no other branch or worktree was created.

---

### P1: Resumable bootstrap ⭐ MVP — slice B

**User Story**: As a developer, I want a failed bootstrap (network down, hook error) to be resumable by running the same command again, so that I never have to clean up by hand.

**Why P1**: Bootstrap steps depend on the network and on project tooling; partial failures are normal.

**Acceptance Criteria**:

1. WHEN bootstrap fails after the worktree was created THEN the system SHALL keep the worktree, exit non-zero, and print the command that resumes and the command that removes it.
2. WHEN I run `gitflow worktree add <type> <name>` and the target path is already a registered worktree on the same branch THEN the system SHALL skip creation and rerun the bootstrap steps.
3. WHEN the target path is a registered worktree on a different branch THEN the system SHALL exit non-zero naming both branches.
4. WHEN the registered worktree's directory no longer exists (prunable) THEN the system SHALL exit non-zero suggesting `git worktree prune`.
5. WHEN `--no-bootstrap` is given THEN the system SHALL create the worktree and skip submodules and hooks.
6. Every bootstrap step the toolkit itself runs SHALL be idempotent; hooks SHALL be documented as required to be idempotent.

**Independent Test**: With a post-create hook that fails on its first run, run `add` twice; the first exits non-zero and keeps the worktree, the second reruns only the bootstrap and exits zero.

---

### P1: Submodules at the branch's gitlinks ⭐ MVP — slice B

**User Story**: As a maintainer of a repository with submodules, I want each new worktree to have its submodules at the commits recorded on that branch, so that every worktree is buildable right away.

**Why P1**: Worktrees do not initialize submodules; forgetting them is the most common bootstrap error.

**Acceptance Criteria**:

1. WHEN `worktree_submodules` is `auto` (default) and the new worktree has a `.gitmodules` file THEN the system SHALL run `git submodule update --init --recursive` inside it.
2. WHEN `worktree_submodules` is `never` THEN the system SHALL skip submodules; WHEN it is `always` THEN it SHALL run the update even without `.gitmodules` (no-op) so that misconfiguration surfaces.
3. The system SHALL check out the gitlinks recorded on the worktree's branch and SHALL NOT move submodules to any other ref.
4. WHEN the submodule update fails THEN the failure SHALL be handled as a bootstrap failure (WT-RES-01).

**Independent Test**: With a repository whose `develop` pins a submodule at commit A and whose `release/1.5.0` pins it at commit B, create both worktrees and assert each submodule HEAD.

---

### P1: Post-create hook ⭐ MVP — slice B

**User Story**: As a maintainer, I want to declare the command that prepares a new worktree (install dependencies, generate files), so that the toolkit stays language-agnostic and each project keeps its own tooling.

**Why P1**: Replaces every hard-coded step of today's wrapper scripts.

**Acceptance Criteria**:

1. WHEN the user's git config has `gitflow.worktreePostCreate` set THEN the system SHALL run it with `bash -c` inside the new worktree after submodules.
2. WHEN the repository's `.gitflow-toolkit` declares `worktree_post_create=<relative path>` THEN the system SHALL treat that path as a repository-provided hook and run it only when the repository is trusted (WT-HOOK-03); otherwise it SHALL print that the hook was skipped and how to trust it, and exit zero.
3. A repository SHALL be trusted when `gitflow.trustHooks=true` is set in its local or the user's git config, or `--trust-hooks` is passed for one run. `--no-hooks` SHALL skip every hook.
4. Hooks SHALL run with the worktree as the current directory and receive `GITFLOW_WORKTREE_PATH`, `GITFLOW_BRANCH`, `GITFLOW_TYPE`, `GITFLOW_NAME`, `GITFLOW_BASE` (remote-tracking base ref, empty when attaching an existing branch) and `GITFLOW_LAYOUT` (`container` or `clone`) in the environment.
5. The repository hook path SHALL be relative, without `..`, resolved inside the **new** worktree, and SHALL be executable; otherwise the system SHALL exit non-zero naming the path.
6. WHEN both hooks are defined THEN the repository hook SHALL run first, then the user hook.
7. WHEN a hook exits non-zero THEN it SHALL be handled as a bootstrap failure (WT-RES-01).
8. `.gitflow-toolkit` itself SHALL still be parsed as data and never executed (CONF-04).

**Independent Test**: With `worktree_post_create=scripts/bootstrap` that writes `$GITFLOW_BRANCH` to a file, run `add` without trust (hook skipped, message printed), then with `--trust-hooks` (file written in the new worktree).

---

### P1: Recognize the workspace layout in the extension ⭐ MVP — slice C

**User Story**: As a developer in VS Code or Cursor, I want the extension to recognize whether I opened a plain repository, one worktree, or a container directory, so that it works with my worktrees instead of reporting "No git repository found".

**Why P1**: It is the user-facing goal of slice C; without it, the container setup is unusable in the editor.

**Acceptance Criteria**:

1. WHEN probing a workspace folder THEN the extension SHALL run `gitflow status --json`; WHEN it fails because the folder is not inside a work tree THEN it SHALL run `gitflow worktree list --json`; WHEN that also fails THEN the folder SHALL be ignored as today.
2. The extension SHALL classify each folder as `repository` (clone layout with one worktree), `worktree` (any worktree of a container, or of a clone with more than one worktree) or `container` (the container directory), from `layout.kind`, `layout.worktreeCount` and which probe succeeded.
3. WHEN a folder is a `repository` THEN the extension SHALL behave exactly as before this feature, except for the new "New Worktree…" command (WT-XMGT-01).
4. WHEN any folder is a `worktree` or a `container` THEN the extension SHALL show a "Worktrees" view listing the worktrees of that repository (branch, type, and `dirty`, `detached`, `locked` or `prunable` markers), grouped by repository when there are several, and marking the ones open in the current window.
5. WHEN a folder is a `container` THEN the Status view SHALL show one root node for the container whose children are its worktrees; a worktree's status SHALL be loaded with `gitflow status --json` in that worktree when its node is expanded or when a command targets it, and commands that act on a branch (`finish`, `sync`, `tag`, open pull request) SHALL run with that worktree as the working directory.
6. Two folders that are worktrees of the same repository, or a container and one of its worktrees, SHALL appear as one repository in the Worktrees view (keyed by `commonDir`), while each worktree keeps its own status root.
7. WHEN a worktree is added or removed by any tool THEN the views SHALL refresh, debounced (watching `<commonDir>/worktrees`).

**Independent Test**: With a fake CLI, open a workspace with a container folder, a worktree folder of another container and a plain repository; assert the classification, the Worktrees view items and that `finish` on a container child ran with the child's path as `cwd`.

---

### P1: Start always creates a worktree in worktree layouts ⭐ MVP — slice C

**User Story**: As a developer working with worktrees, I want every start action in the editor to create a new worktree, so that the long-lived `develop`/`main` worktrees are never switched.

**Why P1**: Switching a long-lived worktree is the mistake worktree users most want to avoid (Q4).

**Acceptance Criteria**:

1. WHEN the target of `gitflow.start.work`, `gitflow.start.release` or `gitflow.start.hotfix` is a `worktree` or a `container` THEN the extension SHALL run `gitflow worktree add … --json` with the same prompts and confirmations as today (EXT-03..05), and SHALL NOT offer an in-place start.
2. WHEN the target is a `repository` THEN the start commands SHALL run `gitflow start` as today.
3. WHEN `worktree add` succeeds THEN the extension SHALL apply `gitflow.worktree.openAfterCreate`: `ask` (default: notification with "Open in New Window", "Add to Workspace" and "Dismiss"), `newWindow`, `addToWorkspace` or `none`.
4. WHEN bootstrap fails THEN the extension SHALL show the CLI error with "Retry" (reruns the same `worktree add`, which resumes as WT-RES-02), "Open Anyway" and "Show Output".
5. WHEN the repository hook was skipped because the repository is not trusted THEN the extension SHALL show a warning with "Show Output"; it SHALL NOT set `gitflow.trustHooks` by itself.

**Independent Test**: With a fake CLI, run `gitflow.start.work` on a container and on a plain repository; assert `worktree add feat x --json` and `start feat x --json` respectively, and the open action chosen.

---

### P2: Manage worktrees from the editor — slice C

**User Story**: As a developer, I want to open, create and remove worktrees from the editor, so that I do not need a terminal for routine worktree management.

**Acceptance Criteria**:

1. The extension SHALL contribute `gitflow.worktree.add` ("New Worktree…", available for every repository kind, including `repository`), `gitflow.worktree.open` (new window), `gitflow.worktree.addToWorkspace`, `gitflow.worktree.reveal` and `gitflow.worktree.remove`, with inline and context-menu actions on Worktrees view items.
2. WHEN `gitflow.worktree.add` runs THEN it SHALL ask for the type (`feat`, `bugfix`, `chore`, `docs`, `release`, `hotfix`) and then follow the start prompts of that type.
3. WHEN `gitflow.worktree.remove` runs THEN the extension SHALL ask with a modal confirmation naming the path and branch, with an option to also delete the local branch; WHEN the CLI refuses (dirty or not integrated) THEN it SHALL show the reason and offer "Remove Anyway" behind a second modal that runs `--force`.
4. The extension SHALL NOT offer removal of the main worktree, of the main or develop branch worktree, or of a worktree open in the current window (the CLI enforces WT-RM-04 too).
5. WHEN a worktree is `prunable` THEN its item SHALL offer no open actions and its tooltip SHALL show the `git worktree prune` hint; the extension SHALL NOT prune by itself.

**Independent Test**: With a fake CLI, remove a dirty worktree: first call refused, second modal accepted, assert `worktree remove feat x --force --json`.

---

### P2: List worktrees — slice A

**User Story**: As a developer, I want `gitflow worktree list` to show my git-flow worktrees and their state, so that I can see what is in progress across branches.

**Acceptance Criteria**:

1. WHEN I run `gitflow worktree list` THEN the system SHALL print one line per worktree with branch, path and a state flag (`clean`, `dirty`, `detached`, `prunable`, `locked`).
2. Worktrees whose branch is not a git-flow branch (including `main`/`develop`) SHALL be listed too, marked as such.
3. WHEN `--json` is given THEN the system SHALL print the result defined in WT-JSON-02.
4. The command SHALL NOT fetch and SHALL NOT modify anything.

**Independent Test**: Create three worktrees (one dirty, one whose directory was deleted) and snapshot both outputs.

---

### P2: Print a worktree path — slice A

**User Story**: As a developer, I want `gitflow worktree path <type> <name>` to print where a branch's worktree lives, so that I can `cd "$(gitflow worktree path feat x)"`.

**Acceptance Criteria**:

1. WHEN the branch has a registered worktree THEN the system SHALL print its absolute path (wherever it is, even outside the template).
2. WHEN it has none THEN the system SHALL print the templated path and exit with status 1 so scripts can tell the difference (`--json`: see WT-JSON-04).
3. The command SHALL NOT fetch and SHALL NOT modify anything.

**Independent Test**: Assert output and status for an existing and a missing worktree.

---

### P2: Remove a worktree safely — slice B

**User Story**: As a developer, I want `gitflow worktree remove <type> <name>` to delete a finished worktree only when nothing would be lost, so that cleanup is routine and safe.

**Acceptance Criteria**:

1. WHEN the worktree has uncommitted or untracked (non-ignored) changes THEN the system SHALL refuse and exit non-zero, unless `--force` is given.
2. WHEN the branch has commits not integrated into its target (develop for work branches, main for release/hotfix) THEN the system SHALL refuse unless `--force` is given. A commit counts as integrated when it is reachable from the remote-tracking target or an equivalent patch is (so rebase merges are recognized).
3. WHEN `--delete-branch` is given THEN the system SHALL also delete the local branch after removing the worktree, under the same safety rules; it SHALL never delete a remote branch.
4. The system SHALL refuse to remove the main worktree, the worktree of the main or develop branch, or the worktree containing the current directory.
5. WHEN the worktree is locked THEN the system SHALL refuse and name the lock reason.
6. The system SHALL fetch before the integration check and SHALL fail if the fetch fails, unless `--offline` is given (then it uses existing remote-tracking refs and warns).

**Independent Test**: Cover dirty, unmerged, rebase-merged, squash-merged (refused without `--force`; see Q6), clean-merged, locked and current-directory cases.

---

### P3: Create a container from a URL — later

**User Story**: As a developer adopting worktrees, I want `gitflow worktree clone <url> [<dir>]` to set up the container layout correctly, so that I do not have to learn its pitfalls.

**Acceptance Criteria**:

1. WHEN I run `gitflow worktree clone <url> [<dir>]` THEN the system SHALL clone the repository bare into `<dir>/.bare`, configure the fetch refspec `+refs/heads/*:refs/remotes/<remote>/*` (which a bare clone omits), fetch, and add a worktree for the develop branch at the templated path for that branch.
2. WHEN `<dir>` exists and is not empty THEN the system SHALL exit non-zero.
3. WHEN the develop branch does not exist on the remote THEN the system SHALL add a worktree for the main branch instead and print a warning.

**Independent Test**: Clone a temp bare remote and assert `.bare`, refspec and the develop worktree.

---

### P3: Container fetch refspec check — later

**User Story**: As a developer with an existing container created by `git clone --bare`, I want the toolkit to detect the missing fetch refspec, so that bases are never resolved from missing or stale remote-tracking refs.

**Acceptance Criteria**:

1. WHEN the container's remote has no fetch refspec creating `refs/remotes/<remote>/*` THEN `gitflow worktree add` SHALL exit non-zero explaining the problem and printing the `git config --add` command that fixes it.
2. WHEN `--fix-refspec` is given THEN the system SHALL add the refspec and continue.

**Independent Test**: Create a container with `git clone --bare` and run `add` with and without the flag.

---

### P3: Help — slices A and B

**Acceptance Criteria**:

1. `gitflow worktree --help` and `gitflow help worktree` SHALL describe every subcommand, option and configuration key of this feature; `gitflow --help` SHALL list the command.

---

## Edge Cases

- WHEN the command runs outside any git repository and no container is found (WT-LAY-08) THEN the system SHALL exit non-zero (as cli-core).
- WHEN the command runs in an intermediate directory of a container (e.g. `<container>/feat`) THEN it SHALL behave as from the container directory.
- WHEN the current worktree is detached, dirty or mid-rebase THEN `worktree add|list|path|remove` SHALL still work (they never touch it); only `start`-like guards on the **new** branch apply.
- WHEN `.gitflow-toolkit` differs between worktrees THEN the system SHALL use the one from the worktree where the command runs (or the blob of WT-LAY-09 from the container directory), and `add` SHALL warn when the new worktree's file has different `worktree_*` keys.
- WHEN a name produces a path longer than the platform allows (Windows) THEN git's error SHALL be reported unchanged and nothing SHALL be left registered.
- WHEN two `add` commands race for the same path THEN at most one SHALL register it; the other SHALL fail as WT-ADD-07 or resume as WT-RES-02.
- WHEN the path template yields a directory inside another worktree THEN the system SHALL exit non-zero (nested worktrees are not supported).
- WHEN the extension's workspace contains the `<clone>.worktrees` directory itself (not a work tree, not a container) THEN the folder SHALL be ignored, as any non-repository folder.
- WHEN a worktree folder open in the editor is removed by another tool THEN the extension SHALL drop its status root on the next refresh and keep the folder in the workspace (VS Code owns workspace folders).

---

## Open Questions

| ID | Question | Answer |
| --- | --- | --- |
| Q1 | Native command vs. plugin mechanism? | **Decided:** native optional command (`design.md` → D1). A plugin mechanism is a separate, deferred feature. |
| Q2 | Support running from a container directory that is not a worktree? | **Decided (2026-12-09): yes, P1** (WT-LAY-08/09). The extension needs it to recognize containers. |
| Q3 | Add `gitflow start … --worktree` as a shortcut? | **Deferred.** One CLI entry point (`worktree add`); the extension decides by layout (WT-XSTART). |
| Q4 | Should `gitflow start` warn when run in a container's develop/main worktree? | **Decided (2026-12-09):** in the extension, starts in worktree layouts always create a worktree (WT-XSTART-01). The CLI `start` keeps its behavior; a warning can come later. |
| Q5 | Default worktree root for clones? | **Decided (2026-12-09):** sibling `<clone>.worktrees`: no nested worktrees for editors and tools to index, nothing to ignore. |
| Q6 | Squash merges cannot be detected by patch equivalence. Accept "remote branch deleted and local tip equals the last pushed tip" as integrated? | Not by default. Keep `--force`; revisit if squash-merge users ask. |
| Q7 | Repository hook trust: git config flag vs. a per-repository allowlist keyed by hook content hash? | Start with the flag; a hash allowlist can come later. |
| Q8 | Should `add` open the worktree in an editor (`--open`)? | No in the CLI; the extension opens it (WT-XSTART-03). |
| Q9 | Machine-readable format: tab-separated `--porcelain` or `--json`? | **Decided (2026-12-09):** `--json` only (WT-D7). |

---

## Requirement Traceability

Tests are proposed names; status becomes **Verified** when the tests pass on the slice's branch.

| Requirement ID | Story | Slice | Status | Tests (proposed) |
| --- | --- | --- | --- | --- |
| WT-ADD-01..09 | Create a worktree for a work branch | A | Verified | `test/worktree-add.bats` |
| WT-LAY-01..09 | Layout detection and path template | A | Verified | `test/worktree-layout.bats`, `test/worktree-add.bats`, `test/config.bats` |
| WT-STAT-01..03 | Layout in `gitflow status` | A | Verified | `test/status.bats` |
| WT-JSON-01..05 | Machine-readable output | A (list, path, add work), B (add versioned, remove) | Verified | `test/worktree-*.bats`, `packages/client/test/worktree.test.ts` |
| WT-LIST-01..04 | List worktrees | A | Verified | `test/worktree-list.bats` |
| WT-PATH-01..03 | Print a worktree path | A | Verified | `test/worktree-list.bats` |
| WT-VER-01..06 | Create a release or hotfix worktree | B | Verified | `test/worktree-versioned.bats` |
| WT-RES-01..06 | Resumable bootstrap | B | Verified | `test/worktree-bootstrap.bats`, `test/worktree-add.bats` |
| WT-SUB-01..04 | Submodules at the branch's gitlinks | B | Verified | `test/worktree-bootstrap.bats` |
| WT-HOOK-01..08 | Post-create hook | B | Verified | `test/worktree-bootstrap.bats` |
| WT-RM-01..06 | Remove a worktree safely | B | Verified | `test/worktree-remove.bats` |
| WT-HELP-01 | Help | A, B | Verified | `test/help.bats` |
| WT-CONF (keys) | Configuration keys (see `design.md`) | A, B | Verified | `test/config.bats` |
| WT-EXT-01..07 | Recognize the workspace layout in the extension | C | Verified | `packages/vscode/test/unit/layout.test.ts`, `repositories.test.ts`, `worktree.test.ts` (views), `test/integration/extension.test.ts` |
| WT-XSTART-01..05 | Start always creates a worktree in worktree layouts | C | Verified | `packages/vscode/test/unit/worktree.test.ts`, `start.test.ts`, `settings.test.ts` |
| WT-XMGT-01..05 | Manage worktrees from the editor | C | Verified | `packages/vscode/test/unit/worktree.test.ts` |
| WT-CLONE-01..03 | Create a container from a URL | later | Pending | `test/worktree-clone.bats` |
| WT-REF-01..02 | Container fetch refspec check | later | Pending | `test/worktree-clone.bats` |

IDs map to the acceptance criteria numbers of each story (e.g. `WT-RM-02` = Remove a worktree safely, criterion 2). The existing START/REL/HOT/VER/CONF/STAT/EXT requirements keep their meaning; WT-VER and WT-EXT reuse them instead of redefining them.

---

## Success Criteria

- [ ] All P1 acceptance criteria covered by `bats` (CLI) and vitest (client, extension) tests on Linux and macOS (`/bin/bash` 3.2), plus a Git Bash smoke run on Windows.
- [ ] `shellcheck` and `npm run check` clean; no new runtime dependency besides `git` and `bash`.
- [ ] A full cycle runs end to end in a temp container with worktrees only, from the container directory: `worktree add feat` → commit → `finish` (from the worktree) → `worktree add release` → `finish` → `tag` → `sync` → `worktree remove` for both, with the develop worktree never switched.
- [ ] Every existing cli-core and ide-integration test still passes unchanged (except additive `status` fields).
- [ ] Manual check in VS Code and Cursor: open `<container>` (with `.bare`), one of its worktrees, and a plain clone; each is recognized and start creates a worktree where expected.
