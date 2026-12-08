# Changelog

All notable changes to the Gitflow Toolkit extension. The extension is versioned independently of the CLI: its releases are tagged `vscode-vX.Y.Z`.

## 0.1.0 (unreleased)

- Status and Actions views, status bar item and commands for `start`, `finish`, `sync` and `tag`, with confirmation before pushing.
- Multi-root workspaces, refresh on git changes, a Gitflow output channel.
- The gitflow CLI is bundled with the extension (used unless `gitflow.cliPath` is set; `gitflow` on `PATH` is the fallback). Requires CLI 0.4.0 or later.
- On VS Code 1.101 or later and on Cursor, registers the bundled gitflow MCP server for the editor's AI assistant, with the extension's CLI and the workspace repositories as its roots. Cursor, which exposes VS Code's MCP server definition API but does not list the servers registered through it, gets it through its own MCP extension API.
- Windows (Git for Windows bash): a timeout or cancellation stops the CLI with the git and gh processes it started; arguments reach the CLI unchanged; repositories are matched to workspace folders and editors whatever path form Git Bash or Windows reports (`C:/x`, `/c/x`, 8.3 short names).
