import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

// The bundled server (dist/bin.cjs, rebuilt here) spawned over stdio,
// running a copy of this checkout's CLI in a temporary repository.
const PACKAGE = fileURLToPath(new URL('..', import.meta.url));
const ROOT = path.resolve(PACKAGE, '../..');
const BIN = path.join(PACKAGE, 'dist', 'bin.cjs');
const MANIFEST = JSON.parse(readFileSync(path.join(PACKAGE, 'package.json'), 'utf8')) as {
  version: string;
  gitflowToolkit: { minCliVersion: string };
};

function compareVersions(a: string, b: string): number {
  const [x = [], y = []] = [a, b].map((version) => version.split('.').map(Number));
  return (x[0] ?? 0) - (y[0] ?? 0) || (x[1] ?? 0) - (y[1] ?? 0) || (x[2] ?? 0) - (y[2] ?? 0);
}

/** Environment without the caller's git settings, with a gh that is never authenticated. */
function isolatedEnv(dir: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith('GIT_') && key !== 'GITFLOW_CLI' && value !== undefined) {
      env[key] = value;
    }
  }
  const bin = path.join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(path.join(bin, 'gh'), '#!/bin/sh\nexit 1\n');
  chmodSync(path.join(bin, 'gh'), 0o755);
  writeFileSync(path.join(dir, 'gitconfig'), '');
  return {
    ...env,
    PATH: `${bin}${path.delimiter}${env.PATH ?? ''}`,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: path.join(dir, 'gitconfig'),
    GIT_AUTHOR_NAME: 'gitflow-toolkit tests',
    GIT_AUTHOR_EMAIL: 'tests@example.invalid',
    GIT_COMMITTER_NAME: 'gitflow-toolkit tests',
    GIT_COMMITTER_EMAIL: 'tests@example.invalid',
  };
}

interface ToolResult {
  isError?: boolean;
  content: { type: string; text?: string }[];
  structuredContent?: Record<string, unknown>;
}

describe('gitflow-toolkit-mcp over stdio', () => {
  let env: Record<string, string>;
  let cli: string;
  let work: string;
  let outside: string;
  let client: Client | undefined;

  beforeAll(() => {
    execFileSync(process.execPath, ['esbuild.mjs'], { cwd: PACKAGE, stdio: 'pipe' });
    const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'gitflow-mcp-e2e-')));
    env = isolatedEnv(dir);

    // A copy of this checkout's CLI. develop reports the previous release
    // until the next one is cut (AD-015): the copy stands in for a release
    // checkout so the server's minimum CLI version check passes.
    const copy = path.join(dir, 'cli');
    execFileSync(process.execPath, [path.join(ROOT, 'packages/vscode/scripts/copy-cli.mjs'), '--out', copy], { stdio: 'pipe' });
    const version = readFileSync(path.join(copy, 'VERSION'), 'utf8').trim();
    if (compareVersions(version, MANIFEST.gitflowToolkit.minCliVersion) < 0) {
      writeFileSync(path.join(copy, 'VERSION'), `${MANIFEST.gitflowToolkit.minCliVersion}\n`);
    }
    cli = path.join(copy, 'bin', 'gitflow');

    const remote = path.join(dir, 'remote.git');
    work = path.join(dir, 'work with spaces');
    outside = path.join(dir, 'outside');
    mkdirSync(outside);
    const git = (cwd: string, ...args: string[]): void => {
      execFileSync('git', args, { cwd, env, stdio: 'pipe' });
    };
    git(dir, 'init', '--quiet', '--bare', remote);
    git(dir, 'init', '--quiet', '--initial-branch=main', work);
    git(work, 'remote', 'add', 'origin', remote);
    writeFileSync(path.join(work, 'VERSION'), '1.4.2\n');
    git(work, 'add', 'VERSION');
    git(work, 'commit', '--quiet', '-m', 'chore: initial commit');
    git(work, 'push', '--quiet', '-u', 'origin', 'main');
    git(work, 'branch', '--quiet', 'develop');
    git(work, 'push', '--quiet', 'origin', 'develop');
    git(work, 'checkout', '--quiet', 'develop');
  });

  afterEach(async () => {
    await client?.close();
    client = undefined;
  });

  async function connect(args: string[], extraEnv: Record<string, string> = {}): Promise<Client> {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [BIN, ...args],
      env: { ...env, ...extraEnv },
      cwd: work,
      stderr: 'pipe',
    });
    client = new Client({ name: 'e2e', version: '1.0.0' });
    await client.connect(transport);
    return client;
  }

  it('lists the tools and reads the status of a real repository', async () => {
    const connected = await connect(['--root', work, '--cli', cli]);

    expect(connected.getServerVersion()).toMatchObject({ name: 'gitflow-toolkit', version: MANIFEST.version });
    const { tools } = await connected.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual(['gitflow_finish', 'gitflow_start', 'gitflow_status', 'gitflow_sync', 'gitflow_tag']);

    const result = (await connected.callTool({ name: 'gitflow_status', arguments: {} })) as ToolResult;

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      repoRoot: work,
      branch: 'develop',
      branchType: 'develop',
      version: { current: '1.4.2', file: 'VERSION', adapter: 'text' },
      next: { release: '1.5.0', majorRelease: '2.0.0', hotfix: '1.4.3' },
    });
    expect(result.content[0]?.text).toMatch(/^On develop \(develop\), version 1\.4\.2, working tree clean\. Next release 1\.5\.0/);
  });

  it('finds the CLI through GITFLOW_CLI and the working directory as the root', async () => {
    const connected = await connect([], { GITFLOW_CLI: cli });

    const result = (await connected.callTool({ name: 'gitflow_status', arguments: {} })) as ToolResult;

    expect(result.structuredContent).toMatchObject({ repoRoot: work });
  });

  it('refuses a repository outside its roots', async () => {
    const connected = await connect(['--root', work, '--cli', cli]);

    const result = (await connected.callTool({ name: 'gitflow_status', arguments: { repository: outside } })) as ToolResult;

    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toBe(`repository ${outside} is outside the allowed roots: ${work}`);
  });

  it('writes nothing but protocol messages on stdout', async () => {
    const child = spawn(process.execPath, [BIN, '--root', work, '--cli', cli], { cwd: work, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    const send = (message: object): void => {
      child.stdin.write(`${JSON.stringify(message)}\n`);
    };
    const responded = (id: number): Promise<void> =>
      new Promise((resolve) => {
        const check = (): void => {
          if (stdout.split('\n').some((line) => line.includes(`"id":${id}`))) {
            child.stdout.off('data', check);
            resolve();
          }
        };
        child.stdout.on('data', check);
        check();
      });

    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'raw', version: '1.0.0' } },
    });
    await responded(1);
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'gitflow_status', arguments: {} } });
    await responded(2);
    const exited = new Promise((resolve) => child.on('exit', resolve));
    child.stdin.end();
    await exited;

    const lines = stdout.split('\n').filter((line) => line !== '');
    expect(lines.length).toBe(2);
    for (const line of lines) {
      expect(JSON.parse(line)).toMatchObject({ jsonrpc: '2.0' });
    }
    expect(JSON.parse(lines[1] ?? '')).toMatchObject({ id: 2, result: { structuredContent: { branch: 'develop' } } });
    // The CLI's human messages and the server's log stay on stderr.
    expect(stderr).toContain('gitflow-toolkit-mcp:');
  });

  it('prints usage and exits 2 on a bad argument, without touching stdout', () => {
    let failure: { status: number; stdout: string; stderr: string } | undefined;
    try {
      execFileSync(process.execPath, [BIN, '--nope'], { env, encoding: 'utf8', stdio: 'pipe' });
    } catch (error) {
      failure = error as { status: number; stdout: string; stderr: string };
    }

    expect(failure?.status).toBe(2);
    expect(failure?.stdout).toBe('');
    expect(failure?.stderr).toMatch(/Unknown option '--nope'[\s\S]*Usage: gitflow-toolkit-mcp/);
  });
});
