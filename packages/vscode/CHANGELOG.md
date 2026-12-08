# Changelog

All notable changes to the Gitflow Toolkit extension. The extension is versioned independently of the CLI: its releases are tagged `vscode-vX.Y.Z`.

## 0.1.0 (unreleased)

- Status and Actions views, status bar item and commands for `start`, `finish`, `sync` and `tag`, with confirmation before pushing.
- Multi-root workspaces, refresh on git changes, a Gitflow output channel.
- The gitflow CLI is bundled with the extension (used unless `gitflow.cliPath` is set; `gitflow` on `PATH` is the fallback). Requires CLI 0.4.0 or later.
- On VS Code 1.101 or later, registers the bundled gitflow MCP server for the editor's AI assistant, with the extension's CLI and the workspace repositories as its roots.
