import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { type GitflowApi, registerTools } from './tools.js';

export type { GitflowApi } from './tools.js';

export interface ServerOptions {
  gitflow: GitflowApi;
  /** Normalized roots (see normalizeRoots). */
  roots: readonly string[];
  /** Version of this server, reported to clients. */
  version: string;
}

/** The gitflow MCP server with its five tools; connect it to a transport. */
export function createServer(options: ServerOptions): McpServer {
  const server = new McpServer(
    { name: 'gitflow-toolkit', title: 'Gitflow Toolkit', version: options.version },
    {
      instructions:
        'Tools for the gitflow-toolkit CLI. Call gitflow_status first to see the branch, versions and available actions. ' +
        'gitflow_start (release, hotfix), gitflow_finish, gitflow_sync and gitflow_tag push to the remote and open pull requests: ' +
        'confirm with the user before calling them. Nothing is ever merged.',
    },
  );
  registerTools(server, { gitflow: options.gitflow, roots: options.roots });
  return server;
}
