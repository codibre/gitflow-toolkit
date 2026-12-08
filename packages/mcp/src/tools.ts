import {
  type FinishResult,
  GitflowCommandError,
  type StartRequest,
  type StartResult,
  type StatusResult,
  type SyncResult,
  type TagResult,
  WORK_BRANCH_NAME_PATTERN,
} from '@codibre/gitflow-toolkit-client';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { RootError, resolveRepository } from './roots.js';
import { finishSummary, startSummary, statusSummary, syncSummary, tagSummary } from './summaries.js';

/** The part of GitflowClient the tools use. */
export interface GitflowApi {
  status(cwd: string, options?: { fetch?: boolean | undefined; signal?: AbortSignal | undefined }): Promise<StatusResult>;
  start(cwd: string, request: StartRequest, options?: { signal?: AbortSignal | undefined }): Promise<StartResult>;
  finish(cwd: string, options?: { signal?: AbortSignal | undefined }): Promise<FinishResult>;
  sync(cwd: string, options?: { signal?: AbortSignal | undefined }): Promise<SyncResult>;
  tag(cwd: string, options?: { signal?: AbortSignal | undefined }): Promise<TagResult>;
}

export interface ToolDependencies {
  gitflow: GitflowApi;
  /** Normalized roots (see normalizeRoots): every tool runs inside one of them. */
  roots: readonly string[];
}

const WORK_TYPES = ['feat', 'bugfix', 'chore', 'docs'] as const;
const START_TYPES = [...WORK_TYPES, 'release', 'hotfix'] as const;

const repository = z
  .string()
  .optional()
  .describe('Folder to run in: one of the server roots or a folder inside one. Optional when the server has a single root.');

// Pushing and opening pull requests is visible to others and cannot be
// undone from the tool: hosts that honour destructiveHint ask the user first.
const READ_ONLY: ToolAnnotations = { readOnlyHint: true, openWorldHint: false };
const PUSHES: ToolAnnotations = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true };

export function registerTools(server: McpServer, deps: ToolDependencies): void {
  server.registerTool(
    'gitflow_status',
    {
      title: 'Gitflow status',
      description:
        'Read the gitflow state of a repository: current branch and its type, version, next release and hotfix versions, ' +
        'open release and hotfix branches, clean working tree, and which gitflow actions are available now. ' +
        'Uses local refs only unless fetch is true. Never changes the repository.',
      inputSchema: {
        repository,
        fetch: z.boolean().optional().describe('Fetch from the remote first (network access).'),
      },
      annotations: READ_ONLY,
    },
    ({ repository: folder, fetch }, extra) =>
      run(deps, folder, (cwd) => deps.gitflow.status(cwd, { fetch: fetch ?? false, signal: extra.signal }), statusSummary),
  );

  server.registerTool(
    'gitflow_start',
    {
      title: 'Start a gitflow branch',
      description:
        'Start a branch with gitflow. feat, bugfix, chore and docs create <type>/<name> from develop locally. ' +
        'release creates release/<version> from develop (next minor; major for the next major; or an explicit version), ' +
        'hotfix creates hotfix/<version> from main (next patch); both bump the version, commit and push the branch.',
      inputSchema: {
        type: z.enum(START_TYPES).describe('Branch type.'),
        name: z
          .string()
          .regex(WORK_BRANCH_NAME_PATTERN)
          .optional()
          .describe('Branch name for feat, bugfix, chore and docs (required for them), e.g. 123-login.'),
        major: z.boolean().optional().describe('release only: bump the major version instead of the minor.'),
        version: z
          .string()
          .regex(/^\d+\.\d+\.\d+$/)
          .optional()
          .describe('release only: explicit X.Y.Z version.'),
        repository,
      },
      annotations: { ...PUSHES, idempotentHint: false },
    },
    (args, extra) => {
      let request: StartRequest;
      try {
        request = startRequest(args);
      } catch (error) {
        return errorResult(error instanceof Error ? error.message : String(error));
      }
      return run(deps, args.repository, (cwd) => deps.gitflow.start(cwd, request, { signal: extra.signal }), startSummary);
    },
  );

  server.registerTool(
    'gitflow_finish',
    {
      title: 'Finish the current branch',
      description:
        'Finish the current gitflow branch: push it and open its pull request (work branches into develop, merged with rebase; ' +
        'release and hotfix branches into main, merged with a merge commit). Reuses an open pull request. Never merges.',
      inputSchema: { repository },
      annotations: PUSHES,
    },
    ({ repository: folder }, extra) => run(deps, folder, (cwd) => deps.gitflow.finish(cwd, { signal: extra.signal }), finishSummary),
  );

  server.registerTool(
    'gitflow_sync',
    {
      title: 'Sync main back',
      description:
        'Open the back-merge pull request from main into develop (or into the open release branch), to be merged with a merge commit. ' +
        'Reports when there is nothing to sync. Never merges.',
      inputSchema: { repository },
      annotations: PUSHES,
    },
    ({ repository: folder }, extra) => run(deps, folder, (cwd) => deps.gitflow.sync(cwd, { signal: extra.signal }), syncSummary),
  );

  server.registerTool(
    'gitflow_tag',
    {
      title: 'Tag the released version',
      description: 'On main, create the tag of the current version (e.g. v1.5.0) and push it. Does nothing when the tag is already on the remote.',
      inputSchema: { repository },
      annotations: PUSHES,
    },
    ({ repository: folder }, extra) => run(deps, folder, (cwd) => deps.gitflow.tag(cwd, { signal: extra.signal }), tagSummary),
  );
}

interface StartArguments {
  type: (typeof START_TYPES)[number];
  name?: string | undefined;
  major?: boolean | undefined;
  version?: string | undefined;
}

/**
 * The client request for gitflow_start. Rules between arguments are checked
 * here so a bad call never runs the CLI; the CLI validates again.
 */
export function startRequest(args: StartArguments): StartRequest {
  const isWork = (WORK_TYPES as readonly string[]).includes(args.type);
  if ((args.major !== undefined || args.version !== undefined) && args.type !== 'release') {
    throw new TypeError('major and version apply to release only');
  }
  if (args.name !== undefined && !isWork) {
    throw new TypeError('name applies to feat, bugfix, chore and docs only');
  }
  if (args.type === 'release') {
    if (args.major === true && args.version !== undefined) {
      throw new TypeError('pass either major or version, not both');
    }
    if (args.version !== undefined) {
      return { type: 'release', version: args.version };
    }
    return args.major === true ? { type: 'release', bump: 'major' } : { type: 'release' };
  }
  if (args.type === 'hotfix') {
    return { type: 'hotfix' };
  }
  if (args.name === undefined) {
    throw new TypeError(`start ${args.type} requires name`);
  }
  return { type: args.type, name: args.name };
}

async function run<T extends object>(
  deps: ToolDependencies,
  folder: string | undefined,
  command: (cwd: string) => Promise<T>,
  summary: (result: T) => string,
): Promise<CallToolResult> {
  let cwd: string;
  try {
    cwd = resolveRepository(deps.roots, folder);
  } catch (error) {
    if (error instanceof RootError) {
      return errorResult(error.message);
    }
    throw error;
  }
  try {
    const result = await command(cwd);
    return { content: [{ type: 'text', text: summary(result) }], structuredContent: { ...(result as Record<string, unknown>) } };
  } catch (error) {
    if (error instanceof GitflowCommandError) {
      return {
        ...errorResult(`gitflow ${error.command} failed (exit code ${error.exitCode}): ${error.message}`),
        structuredContent: { error: { message: error.message, exitCode: error.exitCode }, result: error.result },
      };
    }
    return errorResult(error instanceof Error ? error.message : String(error));
  }
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}
