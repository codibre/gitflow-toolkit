# Gitflow Toolkit for VS Code and Cursor

Start, finish, sync and tag [git-flow](https://nvie.com/posts/a-successful-git-branching-model/) branches without leaving the editor. The extension is a thin front end for the [gitflow-toolkit](https://github.com/codibre/gitflow-toolkit) CLI: every rule of the flow (branch names, bases, version bumps, pull requests) stays in the CLI, and the extension shows its results.

The CLI comes bundled with the extension: you need only `git` and `bash`.

## Features

- **Status view** (Gitflow icon in the activity bar): for each repository in the workspace, the current branch and its type, working tree state, current version and version file, the next release, major release and hotfix versions, the open release and hotfixes, the remote, the GitHub CLI state and the gitflow CLI in use.
- **Actions view**: start a work branch, release or hotfix, finish, sync and tag. An action that does not apply right now shows why in its tooltip; running it anyway lets the CLI explain.
- **Status bar**: `branch type · version` of the repository of the active editor; click it for the list of actions.
- **Command palette**: every action under the `Gitflow` category.
- **Pull requests**: after `finish` or `sync`, open the pull request (or the compare page when the GitHub CLI is not available) from the notification.
- **Multi-root workspaces**: one entry per repository; several folders of the same repository count once.
- **Worktrees**: the extension recognizes a plain repository, a worktree of a repository that uses worktrees (a container directory with a bare repository such as `.bare`, or a clone with extra worktrees) and a container directory opened as a folder. See [Worktrees](#worktrees).
- **Refresh on change**: the views follow branch switches, commits and fetches through VS Code's Git extension (or file watchers on the git directory when it is not available).

Starting a release or hotfix, finishing and syncing ask for confirmation before they push. Every CLI run is logged in the **Gitflow** output channel (`Gitflow: Show Output`): arguments, duration, exit code and stderr, never the environment.

<!-- Screenshots of the Status view, the Actions view and the status bar go here. -->

## Commands

| Command | CLI |
| --- | --- |
| Gitflow: Start Work Branch | `gitflow start feat\|bugfix\|chore\|docs <name>` |
| Gitflow: Start Release | `gitflow start release [--major \| --version X.Y.Z]` |
| Gitflow: Start Hotfix | `gitflow start hotfix` |
| Gitflow: Finish Branch | `gitflow finish` |
| Gitflow: Sync Main Back | `gitflow sync` |
| Gitflow: Tag Version | `gitflow tag` |
| Gitflow: Open Pull Request | the pull request (or compare page) of the last finish or sync |
| Gitflow: Refresh Status | `gitflow status` |
| Gitflow: New Worktree | `gitflow worktree add <type> [<name>]` |
| Gitflow: Open Worktree in New Window | opens the worktree folder in a new window |
| Gitflow: Add Worktree to Workspace | adds the worktree folder to the workspace |
| Gitflow: Reveal Worktree in File Manager | shows the worktree folder in the file manager |
| Gitflow: Remove Worktree | `gitflow worktree remove <type>/<name> [--delete-branch] [--force]` |
| Gitflow: Refresh Worktrees | `gitflow worktree list` |
| Gitflow: Show Actions | the actions of one repository in a quick pick |
| Gitflow: Show Output | the Gitflow output channel |

See the [CLI documentation](https://github.com/codibre/gitflow-toolkit#usage) for what each command does and how to configure the flow per repository (`.gitflow-toolkit`).

## Worktrees

When a repository uses worktrees, the extension follows the [CLI layout](https://github.com/codibre/gitflow-toolkit#worktrees):

- **Container opened as a folder** (for example `~/work/app` holding `.bare/`, `develop/`, `feat/123-login/`): the Status and Actions views show the container with one entry per worktree. A worktree's status loads when you expand it.
- **Worktrees view**: shown when a repository uses worktrees. It lists each worktree with its branch, marks the ones open in this window, dirty, locked or prunable (directory missing: run `git worktree prune`), and offers open in a new window, add to the workspace, reveal and remove.
- **Start in a worktree layout**: `Start Work Branch`, `Start Release` and `Start Hotfix` create a worktree (`gitflow worktree add`) instead of switching the branch of the current folder. In a plain repository they switch branches as before. `Gitflow: New Worktree` creates a worktree in any repository.
- **After creating a worktree**: `gitflow.worktree.openAfterCreate` decides whether to ask, open it in a new window, add it to the workspace or do nothing. When the bootstrap fails (submodules or a hook), the worktree is kept: **Retry** resumes it, **Open Anyway** opens it as it is. A repository hook skipped because the repository is not trusted (`git config gitflow.trustHooks true`) shows a warning.
- **Remove**: asks whether to delete the local branch too. When the CLI refuses (uncommitted changes, commits not integrated into the base), **Remove Anyway** runs it with `--force` after a second confirmation. The main worktree, the worktrees of `main` and `develop` and worktrees open in this window are never offered for removal.
- Worktrees added or removed outside the editor are picked up from `<git common dir>/worktrees`.

## Requirements

- `git` 2.30 or later.
- `bash`: any bash on macOS and Linux. On Windows, the bash of [Git for Windows](https://gitforwindows.org) (found from `git` on `PATH` or the standard install locations; WSL's `bash.exe` is not used). Set `gitflow.bashPath` if it lives elsewhere.
- `node` or `python3` only for repositories whose version file needs them (`package.json`, `pyproject.toml`).
- Optional: the [GitHub CLI](https://cli.github.com/) (`gh`), authenticated, to open pull requests automatically.
- A trusted workspace: the extension runs git and the CLI in your repositories, so it is disabled in Restricted Mode.

## Which CLI runs

1. `gitflow.cliPath`, when set.
2. The CLI bundled with the extension: the CLI of the commit the extension was built from. Its version is shown in the Status view as `gitflow CLI: X.Y.Z (bundled)`.
3. The first `gitflow` on `PATH`.

The bundled CLI wins over a `gitflow` on `PATH`, even a newer one, so the behavior does not depend on the machine. To use your own installation (for example a CLI checkout under development), set `gitflow.cliPath` to its `bin/gitflow`. The extension refuses a CLI older than the minimum it supports and tells you how to update it.

## AI assistants (MCP)

On VS Code 1.101 or later and on Cursor the extension also registers the gitflow [MCP server](https://github.com/codibre/gitflow-toolkit/tree/main/packages/mcp#readme) (as **Gitflow** in VS Code, **gitflow** in Cursor), so Copilot agent mode or Cursor's agent can read the gitflow status and run `start`, `finish`, `sync` and `tag` as tools (`gitflow_status`, `gitflow_start`, `gitflow_finish`, `gitflow_sync`, `gitflow_tag`). The server ships inside the extension and runs with the editor's own Node.js; it uses the same CLI as the extension (`gitflow.cliPath`, else the bundled one) and may only run in the repositories of the workspace. Manage it with `MCP: List Servers` in VS Code, or in Cursor Settings > MCP. VS Code uses its MCP server definition API; Cursor, which exposes that API but does not list the servers registered through it, uses its own MCP extension API (`vscode.cursor.mcp.registerServer`) instead, and the extension registers the server again whenever the repositories or the CLI settings change. The tools that push or open pull requests are marked destructive, so the editor asks before running them.

Older VS Code versions and editors with neither API skip the registration and log it in the Gitflow output channel. There, or in any other MCP client, configure the server by hand as the [MCP server README](https://github.com/codibre/gitflow-toolkit/tree/main/packages/mcp#configuration) shows; for Cursor, in `.cursor/mcp.json`:

```json
{ "mcpServers": { "gitflow": { "command": "npx", "args": ["-y", "@codibre/gitflow-toolkit-mcp"] } } }
```

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `gitflow.cliPath` | empty | Path to the `bin/gitflow` script to run. Empty: the bundled CLI, then `gitflow` on `PATH`. |
| `gitflow.bashPath` | empty | Windows only: the `bash.exe` that runs the CLI. Empty: Git for Windows' bash. |
| `gitflow.statusFetch` | `false` | Fetch from the remote before every status refresh. Off: status uses local refs only and never prompts for credentials. |
| `gitflow.worktree.openAfterCreate` | `ask` | What to do with a new worktree: `ask`, `newWindow`, `addToWorkspace` or `none`. |
| `gitflow.timeoutSeconds` | `120` | Seconds a command may run before it is stopped (status refreshes use at most 30). |

## Installing

- **VS Code**: install **Gitflow Toolkit** (`codibre.gitflow-toolkit`) from the Extensions view or the [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=codibre.gitflow-toolkit).
- **Cursor, VSCodium and other editors using Open VSX**: install it from the Extensions view; it is published to [Open VSX](https://open-vsx.org/extension/codibre/gitflow-toolkit) too.
- **From a `.vsix`**: download it from the [GitHub releases](https://github.com/codibre/gitflow-toolkit/releases) (tags `vscode-vX.Y.Z`) and run `Extensions: Install from VSIX...`, or `code --install-extension gitflow-toolkit-X.Y.Z.vsix` (`cursor --install-extension` in Cursor).

## Issues and source

The extension lives in [`packages/vscode`](https://github.com/codibre/gitflow-toolkit/tree/main/packages/vscode) of the gitflow-toolkit repository. Report problems in its [issue tracker](https://github.com/codibre/gitflow-toolkit/issues), with the Gitflow output channel when relevant.

## License

[MIT](LICENSE)
