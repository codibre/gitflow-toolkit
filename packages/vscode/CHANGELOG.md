# Changelog

All notable changes to the Gitflow Toolkit extension. The extension is versioned independently of the CLI: its releases are tagged `vscode-vX.Y.Z`.

## 0.2.0

- Worktree support: recognizes plain repositories, worktrees (a container with a bare repository such as `.bare`, or a clone with extra worktrees) and container directories opened as folders.
- Container folders show one entry per worktree in the Status and Actions views; each status loads when expanded.
- A Worktrees view lists the worktrees with their state (open, dirty, locked, prunable) and refreshes when worktrees are added or removed outside the editor.
- In a worktree layout, `Start Work Branch`, `Start Release` and `Start Hotfix` create a worktree instead of switching branches; the `gitflow.worktree.openAfterCreate` setting decides whether to ask, open it in a new window, add it to the workspace or do nothing. A failed bootstrap offers Retry and Open Anyway.
- New commands: New Worktree, Open Worktree in New Window, Add Worktree to Workspace, Reveal Worktree in File Manager, Remove Worktree (with an optional local branch deletion and a confirmed `--force`) and Refresh Worktrees.
- Bundles CLI 0.5.0. With an older CLI set in `gitflow.cliPath`, worktree features are off and every folder is treated as a plain repository.

## 0.1.0

- Status and Actions views, status bar item and commands for `start`, `finish`, `sync` and `tag`, with confirmation before pushing.
- Multi-root workspaces, refresh on git changes, a Gitflow output channel.
- The gitflow CLI is bundled with the extension (used unless `gitflow.cliPath` is set; `gitflow` on `PATH` is the fallback). Requires CLI 0.4.0 or later.
- On VS Code 1.101 or later and on Cursor, registers the bundled gitflow MCP server for the editor's AI assistant, with the extension's CLI and the workspace repositories as its roots. Cursor, which exposes VS Code's MCP server definition API but does not list the servers registered through it, gets it through its own MCP extension API.
- Windows (Git for Windows bash): a timeout or cancellation stops the CLI with the git and gh processes it started; arguments reach the CLI unchanged; repositories are matched to workspace folders and editors whatever path form Git Bash or Windows reports (`C:/x`, `/c/x`, 8.3 short names).
