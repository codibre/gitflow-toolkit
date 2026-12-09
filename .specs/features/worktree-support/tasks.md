# Worktree Support Tasks

**Spec**: `spec.md` · **Design**: `design.md`
**Status**: Scheduled (2026-12-09). Every task follows TDD (RED → GREEN → REFACTOR) and the gates in `.specs/codebase/TESTING.md` (`make check`, `npm run check`). Per AD-012 this file is removed once the feature ships.

## Delivery

Each slice is one branch and one pull request into `develop` (rebase merge), stacked on this spec branch (L-002):

| Slice | Branch | Base | Content |
| --- | --- | --- | --- |
| Spec | `docs/worktree-support` | `origin/develop` | This folder, ROADMAP and STATE |
| A | `feat/worktree-cli` | `docs/worktree-support` | Layout (with container directory), config keys, `worktree add` for work branches, `list`, `path`, `--json`, `status.layout`, help |
| B | `feat/worktree-versioned` | `feat/worktree-cli` | `start` refactor, release/hotfix worktrees, bootstrap (submodules, hooks, resume), `remove` |
| C | `feat/worktree-vscode` | `feat/worktree-versioned` | Client methods, extension classification, Worktrees view, start routing, worktree commands |

P3 (`worktree clone`, refspec check) is left for a later delivery.

## Slice A — CLI core (`feat/worktree-cli`)

| # | Task | Requirements | Depends on | Done when |
| --- | --- | --- | --- | --- |
| A1 | Test helper `make_container` (bare origin, bare local `.bare` with fetch refspec, develop worktree) and `make_container --git-file` (`.git` file + `repo.git`) | — | — | Helper used by a smoke test |
| A2 | Split the config parser into `config_parse` + `config_load` + `config_load_ref`; add keys `worktree_root`, `worktree_path` with validation | WT-LAY-05, WT-LAY-09, WT-CONF | — | `config.bats` green, existing cases unchanged |
| A3 | `lib/worktree.sh`: repository discovery (work tree or container search), layout, root, template expansion, path normalization, `git worktree list --porcelain` parsing | WT-LAY-01..08 | A1, A2 | `worktree-layout.bats` green on Linux and bash 3.2 |
| A4 | `lib/commands/worktree.sh` dispatch + `worktree add` for work branches (new, local, remote-only, conflicts), no bootstrap yet | WT-ADD-01..09, WT-JSON-01, WT-JSON-03 (work branches) | A3 | `worktree-add.bats` green |
| A5 | `worktree list` and `worktree path` (human + `--json`) | WT-LIST-01..04, WT-PATH-01..03, WT-JSON-02, WT-JSON-04 | A3 | `worktree-list.bats` green |
| A6 | `status.layout` (JSON + human line) | WT-STAT-01..03 | A3 | `status.bats` green, existing snapshots extended only |
| A7 | Help for `worktree` (add/list/path), `gitflow --help` entry, README section (layouts, container directory) | WT-HELP-01 (partial) | A4, A5 | `help.bats` green |

## Slice B — versioned branches, bootstrap, removal (`feat/worktree-versioned`)

| # | Task | Requirements | Depends on | Done when |
| --- | --- | --- | --- | --- |
| B1 | Refactor `start` into create + checkout strategy; split preflight. No behavior change | — (enables WT-VER) | A | Full cli-core suite green before and after, alone in its commit |
| B2 | `worktree add release|hotfix` (new: bump in worktree, rollback before push; attach existing `<X.Y.Z>`) | WT-VER-01..06, WT-JSON-03 | B1 | `worktree-versioned.bats` green, also from the container directory |
| B3 | Bootstrap: submodules (`worktree_submodules`), resume, `--no-bootstrap` | WT-SUB-01..04, WT-RES-01..06 | A4 | `worktree-bootstrap.bats` green |
| B4 | Hooks: repository hook with trust, user hook, environment, order, JSON `bootstrap` field | WT-HOOK-01..08 | B3 | `worktree-hooks.bats` green |
| B5 | `worktree remove`: dirty/integration checks, `--delete-branch`, guards, `--offline`, `--json` | WT-RM-01..06, WT-JSON-05 | A5 | `worktree-remove.bats` green |
| B6 | Help and README for B (hooks and trust model); e2e worktree-only cycle from the container directory | WT-HELP-01, success criteria | B2–B5 | `e2e.bats` green; macOS bash 3.2 job green |

## Slice C — extension (`feat/worktree-vscode`)

| # | Task | Requirements | Depends on | Done when |
| --- | --- | --- | --- | --- |
| C1 | Client: worktree methods and types, optional `StatusResult.layout` | WT-JSON-01..05 | B | `packages/client` tests green |
| C2 | `layout.ts`: folder probe and classification; registry groups by `commonDir`, lazy status roots for containers | WT-EXT-01..03, WT-EXT-05, WT-EXT-06 | C1 | Unit tests green |
| C3 | Worktrees view + `gitflow.hasWorktrees` context + watcher on `<commonDir>/worktrees` | WT-EXT-04, WT-EXT-07 | C2 | Unit tests green |
| C4 | Start routing in worktree layouts, `openAfterCreate`, bootstrap failure and untrusted hook handling | WT-XSTART-01..05 | C2 | `start.test.ts` green |
| C5 | Worktree commands (add, open, add to workspace, reveal, remove with force flow), menus, setting | WT-XMGT-01..05 | C3, C4 | Unit tests green; integration test in the VS Code host |
| C6 | Extension README/CHANGELOG, manual check in VS Code and Cursor (container, worktree, plain clone) | success criteria | C5 | Checklist recorded in the PR |

## Notes

- B1 is the riskiest change (it touches `start`); land it in its own commit behind the unchanged cli-core tests.
- After each slice merges, the next PR is retargeted to `develop` (L-002).
