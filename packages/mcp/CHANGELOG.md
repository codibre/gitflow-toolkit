# Changelog

All notable changes to the gitflow-toolkit MCP server (`@codibre/gitflow-toolkit-mcp`). The server is versioned independently of the CLI: its releases are tagged `mcp-vX.Y.Z`.

## 0.2.0

- Bundles CLI 0.5.1: `gitflow_status` now reports the repository layout (`layout`: plain clone, clone with extra worktrees, or container directory with a bare repository) in its structured content, as the extension does.
- Windows: worktree paths from the client are in the canonical native form.

## 0.1.0

- Stdio MCP server with the tools `gitflow_status`, `gitflow_start`, `gitflow_finish`, `gitflow_sync` and `gitflow_tag`, restricted to the `--root` folders, with read-only and destructive annotations.
- The gitflow CLI is bundled with the package (used unless `--cli` or `GITFLOW_CLI` is set; `gitflow` on `PATH` is the fallback). Requires CLI 0.4.0 or later.
- Windows (Git for Windows bash): a timeout stops the CLI with the git and gh processes it started; arguments reach the CLI unchanged; `--root`, `repository` and the reported `repoRoot` share one path form (long native path, 8.3 short names expanded).
