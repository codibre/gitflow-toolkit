# Roadmap

## Milestone 1 — 0.1.0: core CLI

| Feature | Spec | Status |
| --- | --- | --- |
| CLI core (start, version adapters, finish, sync, tag, help, config) | [features/cli-core/spec.md](../features/cli-core/spec.md) | Done — released in `0.1.0` |

## Milestone 2 — adoption helpers (candidates)

- Reusable CI workflows wrapping `gitflow tag` and `gitflow sync`.
- `gitflow setup-rulesets`: applies the recommended GitHub rulesets via `gh api`.
- Branch-name check usable as a CI step or `pre-push` hook.

## Milestone 3 — IDE integration

The CLI stays the single source of truth; every integration spawns `gitflow --json` and renders the result.

| Deliverable | Branch | Spec | Status |
| --- | --- | --- | --- |
| `gitflow status` and `--json` on every command (CLI `0.4.0`) | `feat/cli-json-output` | [features/ide-integration/spec.md](../features/ide-integration/spec.md) (JSON, STAT, HINT) | Implemented |
| TypeScript client and npm workspaces (`packages/client`) | `feat/ts-client` | same (CLIENT, WS, VERS) | Implemented |
| VS Code / Cursor extension (`packages/vscode`) | `feat/vscode-extension` | same (EXT) | Implemented |
| Extension packaging with bundled CLI; Marketplace and Open VSX publishing | `feat/extension-packaging` | same (PKG, VERS-04) | Implemented |
| MCP server (`packages/mcp`), npm package, registration from the extension | `feat/mcp-server` | same (MCP) | Implemented |

Deliverables are sequential (each builds on the previous) and ship as a stack of pull requests. All five are implemented; the first package publishes wait for CLI `0.4.0` on `main`, the `codibre` publisher/namespace/npm organization and the publish secrets. The stack ends with `chore/github-release`: the `release` workflow also publishes the GitHub Release for each tag and backfills the missing ones ([features/github-release/spec.md](../features/github-release/spec.md)). Packages are versioned independently of the CLI (`vscode-vX.Y.Z`, `mcp-vX.Y.Z` tags); see the design's versioning section.

## Milestone 4 — worktree support

Optional `gitflow worktree` command (container layout with or without `.bare`, and clone layout) and native worktree handling in the extension. Spec: [features/worktree-support/spec.md](../features/worktree-support/spec.md).

| Slice | Branch | Content | Status |
| --- | --- | --- | --- |
| Spec | `docs/worktree-support` | Spec, design, tasks | In review |
| A | `feat/worktree-cli` | Layout and container directory, `worktree add` (work branches), `list`, `path`, `--json`, `status.layout` | Implemented |
| B | `feat/worktree-versioned` | Release/hotfix worktrees, bootstrap (submodules, hooks, resume), `remove` | Implemented |
| C | `feat/worktree-vscode` | Client methods, layout recognition, Worktrees view, start always creates a worktree in worktree layouts | Implemented |

## Later (not committed)

- Package-manager distribution of the CLI itself (npm, pipx); the IDE packages are covered by Milestone 3.
- More version adapters (e.g. Cargo, Maven/Gradle).
- Pre-release versions.
- Machine-readable error codes in the JSON output (`error.code`).
- Other editors (JetBrains, Neovim) on top of the TypeScript client or the MCP server.
- MCP `roots` support (use the client's roots instead of `--root` arguments).
