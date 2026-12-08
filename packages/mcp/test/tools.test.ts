import {
  CliNotFoundError,
  type FinishResult,
  GitflowCommandError,
  type StartRequest,
  type StatusResult,
  type SyncResult,
  type TagResult,
} from '@codibre/gitflow-toolkit-client';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createServer, type GitflowApi } from '../src/server.js';

interface Call {
  command: string;
  cwd: string;
  request?: StartRequest;
  fetch?: boolean | undefined;
  signal?: AbortSignal | undefined;
}

const STATUS: StatusResult = {
  cliVersion: '0.4.0',
  repoRoot: '/repo',
  gitDir: '/repo/.git',
  gitCommonDir: '/repo/.git',
  branch: 'develop',
  branchType: 'develop',
  operation: null,
  clean: true,
  config: { mainBranch: 'main', developBranch: 'develop', remote: 'origin', tagPrefix: 'v' },
  version: { current: '1.4.2', file: 'VERSION', adapter: 'text' },
  openRelease: null,
  openHotfixes: [],
  next: { release: '1.5.0', majorRelease: '2.0.0', hotfix: '1.4.3' },
  remote: { name: 'origin', url: null, webUrl: null },
  gh: { installed: false, authenticated: false },
};

/** A GitflowApi that records calls and answers with canned results or errors. */
class FakeGitflow implements GitflowApi {
  readonly calls: Call[] = [];
  failure: Error | undefined;
  finishResult: FinishResult = {
    base: 'develop',
    head: 'feat/login',
    pushed: true,
    pullRequest: { url: 'https://github.com/o/r/pull/7', state: 'created' },
    compareUrl: null,
    mergeMethod: 'rebase',
  };
  syncResult: SyncResult = { base: 'develop', head: 'main', upToDate: true, pullRequest: null, compareUrl: null, mergeMethod: 'merge' };
  tagResult: TagResult = { tag: 'v1.5.0', version: '1.5.0', commit: 'abcdef0123456789', created: true, pushed: true };

  status(cwd: string, options: { fetch?: boolean | undefined; signal?: AbortSignal | undefined } = {}) {
    this.calls.push({ command: 'status', cwd, fetch: options.fetch, signal: options.signal });
    return this.answer(STATUS);
  }

  start(cwd: string, request: StartRequest) {
    this.calls.push({ command: 'start', cwd, request });
    const branch = 'name' in request ? `${request.type}/${request.name}` : `${request.type}/1.5.0`;
    const versioned = request.type === 'release' || request.type === 'hotfix';
    return this.answer({ branch, type: request.type, base: 'origin/develop', pushed: versioned, ...(versioned ? { version: '1.5.0' } : {}) });
  }

  finish(cwd: string) {
    this.calls.push({ command: 'finish', cwd });
    return this.answer(this.finishResult);
  }

  sync(cwd: string) {
    this.calls.push({ command: 'sync', cwd });
    return this.answer(this.syncResult);
  }

  tag(cwd: string) {
    this.calls.push({ command: 'tag', cwd });
    return this.answer(this.tagResult);
  }

  private answer<T>(result: T): Promise<T> {
    return this.failure === undefined ? Promise.resolve(result) : Promise.reject(this.failure);
  }
}

interface ToolResult {
  isError?: boolean;
  content: { type: string; text?: string }[];
  structuredContent?: Record<string, unknown>;
}

describe('MCP tools', () => {
  let root: string;
  let other: string;
  let gitflow: FakeGitflow;
  let client: Client;

  async function connect(roots: string[]): Promise<Client> {
    const server = createServer({ gitflow, roots, version: '0.1.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const connected = new Client({ name: 'test', version: '1.0.0' });
    await connected.connect(clientTransport);
    return connected;
  }

  async function call(name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
    return (await client.callTool({ name, arguments: args })) as ToolResult;
  }

  function text(result: ToolResult): string {
    return result.content.map((item) => item.text ?? '').join('\n');
  }

  beforeEach(async () => {
    const base = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'gitflow-mcp-tools-')));
    root = path.join(base, 'repo');
    other = path.join(base, 'other');
    mkdirSync(root);
    mkdirSync(other);
    gitflow = new FakeGitflow();
    client = await connect([root]);
  });

  afterEach(async () => {
    await client.close();
  });

  it('lists the five tools with their annotations', async () => {
    const { tools } = await client.listTools();

    expect(Object.fromEntries(tools.map((tool) => [tool.name, tool.annotations]))).toEqual({
      gitflow_status: { readOnlyHint: true, openWorldHint: false },
      gitflow_start: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
      gitflow_finish: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
      gitflow_sync: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
      gitflow_tag: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    });
    for (const tool of tools) {
      expect(tool.title).toBeTruthy();
      expect(tool.description).toBeTruthy();
      expect(tool.inputSchema.properties).toHaveProperty('repository');
    }
  });

  it('describes the start arguments in the input schema', async () => {
    const { tools } = await client.listTools();
    const start = tools.find((tool) => tool.name === 'gitflow_start');

    expect(start?.inputSchema.required).toEqual(['type']);
    expect(start?.inputSchema.properties).toMatchObject({
      type: { enum: ['feat', 'bugfix', 'chore', 'docs', 'release', 'hotfix'] },
      name: { type: 'string', pattern: '^[a-z0-9][a-z0-9._-]*$' },
      major: { type: 'boolean' },
      version: { type: 'string' },
    });
  });

  it('gitflow_status returns the CLI result as structured content plus a summary', async () => {
    const result = await call('gitflow_status');

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual(STATUS);
    expect(text(result)).toBe(
      'On develop (develop), version 1.4.2, working tree clean. Next release 1.5.0 (major 2.0.0), next hotfix 1.4.3. No open release.',
    );
    expect(gitflow.calls).toMatchObject([{ command: 'status', cwd: root, fetch: false }]);
    expect(gitflow.calls[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('gitflow_status passes fetch and runs in the given repository', async () => {
    mkdirSync(path.join(root, 'sub'));

    await call('gitflow_status', { repository: 'sub', fetch: true });

    expect(gitflow.calls).toMatchObject([{ command: 'status', cwd: path.join(root, 'sub'), fetch: true }]);
  });

  it.each([
    [{ type: 'feat', name: 'login' }, { type: 'feat', name: 'login' }, 'Started feat/login from origin/develop (not pushed).'],
    [{ type: 'release' }, { type: 'release' }, 'Started release/1.5.0 (version 1.5.0) from origin/develop and pushed it.'],
    [{ type: 'release', major: true }, { type: 'release', bump: 'major' }, undefined],
    [{ type: 'release', version: '3.0.0' }, { type: 'release', version: '3.0.0' }, undefined],
    [{ type: 'hotfix' }, { type: 'hotfix' }, undefined],
  ])('gitflow_start %j runs start %j', async (args, request, summary) => {
    const result = await call('gitflow_start', args);

    expect(result.isError).toBeFalsy();
    expect(gitflow.calls).toEqual([{ command: 'start', cwd: root, request }]);
    if (summary !== undefined) {
      expect(text(result)).toBe(summary);
    }
  });

  it.each([
    [{ type: 'feat', name: 'Bad Name' }, /name/],
    [{ type: 'feat' }, /requires name/],
    [{ type: 'release', name: 'x' }, /name applies to feat, bugfix, chore and docs/],
    [{ type: 'release', major: true, version: '3.0.0' }, /either major or version/],
    [{ type: 'hotfix', major: true }, /major and version apply to release/],
    [{ type: 'docs', name: 'x', version: '1.0.0' }, /major and version apply to release/],
    [{ type: 'release', version: '3.0' }, /version/],
    [{ type: 'main' }, /type/],
  ])('gitflow_start rejects %j without running the CLI', async (args, message) => {
    const result = await call('gitflow_start', args);

    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(message);
    expect(gitflow.calls).toEqual([]);
  });

  it('gitflow_finish reports the pull request', async () => {
    const result = await call('gitflow_finish');

    expect(result.structuredContent).toEqual(gitflow.finishResult);
    expect(text(result)).toBe('Pushed feat/login. Opened the pull request feat/login → develop: https://github.com/o/r/pull/7. Merge it with rebase.');
  });

  it('gitflow_finish points to the compare page when gh did not open the pull request', async () => {
    gitflow.finishResult = { ...gitflow.finishResult, pullRequest: null, compareUrl: 'https://github.com/o/r/compare/develop...feat/login?expand=1' };

    const result = await call('gitflow_finish');

    expect(text(result)).toBe(
      'Pushed feat/login. Create the pull request feat/login → develop: https://github.com/o/r/compare/develop...feat/login?expand=1. Merge it with rebase.',
    );
  });

  it('gitflow_sync reports when there is nothing to sync, and an existing pull request otherwise', async () => {
    expect(text(await call('gitflow_sync'))).toBe('Nothing to sync: develop already contains main.');

    gitflow.syncResult = { ...gitflow.syncResult, upToDate: false, pullRequest: { url: 'https://github.com/o/r/pull/8', state: 'existing' } };
    expect(text(await call('gitflow_sync'))).toBe(
      'The pull request main → develop is already open: https://github.com/o/r/pull/8. Merge it with a merge commit.',
    );
  });

  it('gitflow_tag reports the tag', async () => {
    expect(text(await call('gitflow_tag'))).toBe('Created tag v1.5.0 on abcdef0 and pushed it.');

    gitflow.tagResult = { ...gitflow.tagResult, created: false, pushed: false };
    expect(text(await call('gitflow_tag'))).toBe('Tag v1.5.0 already exists on the remote; nothing to do.');
  });

  it('returns a CLI failure as an error result with the message, the exit code and the partial result', async () => {
    gitflow.failure = new GitflowCommandError({
      command: 'finish',
      exitCode: 1,
      message: 'cannot push feat/login',
      result: { pushed: false },
      warnings: [],
      stderr: '',
    });

    const result = await call('gitflow_finish');

    expect(result.isError).toBe(true);
    expect(text(result)).toBe('gitflow finish failed (exit code 1): cannot push feat/login');
    expect(result.structuredContent).toEqual({ error: { message: 'cannot push feat/login', exitCode: 1 }, result: { pushed: false } });
  });

  it('returns a setup failure (CLI not found) as an error result', async () => {
    gitflow.failure = new CliNotFoundError(['/nowhere/gitflow']);

    const result = await call('gitflow_status');

    expect(result.isError).toBe(true);
    expect(text(result)).toMatch(/gitflow CLI not found; tried: \/nowhere\/gitflow/);
  });

  it('refuses a repository outside the roots without running the CLI', async () => {
    const result = await call('gitflow_tag', { repository: other });

    expect(result.isError).toBe(true);
    expect(text(result)).toBe(`repository ${other} is outside the allowed roots: ${root}`);
    expect(gitflow.calls).toEqual([]);
  });

  it('asks for a repository when the server has several roots', async () => {
    await client.close();
    client = await connect([root, other]);

    const result = await call('gitflow_status');

    expect(result.isError).toBe(true);
    expect(text(result)).toBe(`the server has several roots: ${root}, ${other}; pass repository with one of them`);
    expect(gitflow.calls).toEqual([]);

    await call('gitflow_status', { repository: other });
    expect(gitflow.calls).toMatchObject([{ command: 'status', cwd: other }]);
  });
});
