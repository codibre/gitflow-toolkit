# gitflow-toolkit MCP server

An [MCP](https://modelcontextprotocol.io) server that lets AI assistants (VS Code Copilot agent mode, Cursor, Claude Code and other MCP clients) read the gitflow state of a repository and run [gitflow-toolkit](https://github.com/codibre/gitflow-toolkit) commands as typed tools. It is a thin layer over the CLI: every rule of the flow (branch names, bases, version bumps, pull requests) stays in the CLI, and nothing is ever merged.

The CLI comes bundled with the package: you need Node.js 20+, `git` and `bash`.

```sh
npx -y @codibre/gitflow-toolkit-mcp --root /path/to/repo
```

The server speaks MCP over stdio; MCP clients start it for you (see [Configuration](#configuration)).

## Tools

| Tool | CLI | Annotations |
| --- | --- | --- |
| `gitflow_status` | `gitflow status [--fetch]` | `readOnlyHint: true`, `openWorldHint: false` |
| `gitflow_start` | `gitflow start feat\|bugfix\|chore\|docs <name>`, `start release [--major \| --version X.Y.Z]`, `start hotfix` | `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: false`, `openWorldHint: true` |
| `gitflow_finish` | `gitflow finish` | `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: true`, `openWorldHint: true` |
| `gitflow_sync` | `gitflow sync` | same as `gitflow_finish` |
| `gitflow_tag` | `gitflow tag` | same as `gitflow_finish` |

Arguments:

- Every tool takes an optional `repository`: a root of the server or a folder inside one (relative paths are resolved against the only root). It may be left out when the server has a single root.
- `gitflow_status`: `fetch` (boolean) fetches from the remote first; otherwise only local refs are read.
- `gitflow_start`: `type` (`feat`, `bugfix`, `chore`, `docs`, `release`, `hotfix`); `name` for the four work types (required, `^[a-z0-9][a-z0-9._-]*$`); `major` or `version` (`X.Y.Z`) for `release` only, not both.

Each tool returns the CLI's JSON `result` as structured content and a one-line summary as text (for example `Started release/1.5.0 (version 1.5.0) from origin/develop and pushed it.`). A CLI failure is a tool error (`isError: true`) with the CLI message and exit code, and the fields already known as structured content. A `repository` outside the roots is refused without running anything.

The tools that push or open pull requests are annotated as destructive: they are visible to others and cannot be undone from the tool, so clients that honour the hint ask before running them. Confirm before letting an assistant call them.

## Options

```text
gitflow-toolkit-mcp [--root <folder>]... [--cli <path>] [--bash <path>]
```

| Option | Description |
| --- | --- |
| `--root <folder>` | A folder the tools may run in; repeat it for several. Default: the working directory the client starts the server in. Symlinks are resolved: a path that leaves every root is refused. |
| `--cli <path>` | The `bin/gitflow` to run. |
| `--bash <path>` | The bash that runs the CLI (Windows: Git for Windows' `bash.exe`, found automatically otherwise). |
| `--version`, `--help` | Print the version or the usage. |

Which CLI runs: `--cli`, then the `GITFLOW_CLI` environment variable, then the CLI bundled with the package (the CLI of the commit the package was built from), then `gitflow` on `PATH`. The server refuses a CLI older than the minimum it supports (`gitflowToolkit.minCliVersion` in `package.json`). Logs go to stderr; stdout carries only the protocol.

## Configuration

Replace `/path/to/repo` with your repository, or leave `--root` out when the client starts the server in the repository.

### VS Code

With the [Gitflow Toolkit extension](https://github.com/codibre/gitflow-toolkit/tree/main/packages/vscode#readme) on VS Code 1.101 or later there is nothing to configure: the extension registers this server (bundled in the extension) with the workspace repositories as roots.

Without the extension, add it to the workspace's `.vscode/mcp.json` (top-level key `servers`):

```json
{
  "servers": {
    "gitflow": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@codibre/gitflow-toolkit-mcp", "--root", "${workspaceFolder}"]
    }
  }
}
```

The current VS Code docs call `.vscode/mcp.json` the older format and also read a workspace `.mcp.json` with the `mcpServers` shape shown for Claude Code below.

### Cursor

`.cursor/mcp.json` in the project (or `~/.cursor/mcp.json` for every project):

```json
{
  "mcpServers": {
    "gitflow": {
      "command": "npx",
      "args": ["-y", "@codibre/gitflow-toolkit-mcp", "--root", "${workspaceFolder}"]
    }
  }
}
```

To verify: the `mcpServers` shape is Cursor's documented format, but this snippet and the `${workspaceFolder}` interpolation have not been checked in Cursor yet. With the Gitflow Toolkit extension installed, Cursor gets the server from the extension and needs no configuration. If `${workspaceFolder}` is not expanded, use the absolute path of the repository.

### Claude Code

```sh
claude mcp add gitflow -- npx -y @codibre/gitflow-toolkit-mcp
```

Claude Code starts the server in the project directory, which becomes its root. Add `--scope project` to share it with the team through the project's `.mcp.json`:

```json
{
  "mcpServers": {
    "gitflow": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@codibre/gitflow-toolkit-mcp"]
    }
  }
}
```

### Other clients

Any MCP client that starts stdio servers: command `npx`, arguments `-y @codibre/gitflow-toolkit-mcp --root <repository>`. To try the tools by hand:

```sh
npx -y @modelcontextprotocol/inspector npx -y @codibre/gitflow-toolkit-mcp --root .
```

## Requirements

- Node.js 20 or later (`npx`).
- `git` 2.30 or later and `bash` (on Windows, Git for Windows' bash).
- Optional: the [GitHub CLI](https://cli.github.com/) (`gh`), authenticated, to open pull requests automatically; otherwise `gitflow_finish` and `gitflow_sync` return the compare page to open.

## Versioning

The server is versioned independently of the CLI and released from `main` with `mcp-vX.Y.Z` tags; see [CHANGELOG.md](CHANGELOG.md) and the repository's [Releases](https://github.com/codibre/gitflow-toolkit#releases) section.

## License

MIT
