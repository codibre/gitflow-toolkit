import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GitflowClient } from '../src/client.js';
import { GitflowCommandError } from '../src/errors.js';
import { tempDir } from './fake.js';

// Runs the client against this checkout's bin/gitflow in temporary
// repositories: a bare remote plus a clone with main and develop, as the
// bats scenarios do.
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const CLI = path.join(ROOT, 'bin', 'gitflow');
const CLI_VERSION = readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim();

function isolatedEnv(dir: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith('GIT_')) {
      env[key] = value;
    }
  }
  // A gh that is never authenticated, so status stays offline.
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

interface Repository {
  env: NodeJS.ProcessEnv;
  work: string;
  git: (...args: string[]) => void;
}

/** A fresh bare remote and a clone on develop; each test gets its own. */
function createRepository(): Repository {
  const dir = tempDir('gitflow-smoke-');
  const env = isolatedEnv(dir);
  const remote = path.join(dir, 'remote.git');
  const work = path.join(dir, 'work with spaces');
  const run = (cwd: string, ...args: string[]): void => {
    execFileSync('git', args, { cwd, env, stdio: 'pipe' });
  };
  run(dir, 'init', '--quiet', '--bare', remote);
  run(dir, 'init', '--quiet', '--initial-branch=main', work);
  run(work, 'remote', 'add', 'origin', remote);
  writeFileSync(path.join(work, 'VERSION'), '1.4.2\n');
  run(work, 'add', 'VERSION');
  run(work, 'commit', '--quiet', '-m', 'chore: initial commit');
  run(work, 'push', '--quiet', '-u', 'origin', 'main');
  run(work, 'branch', '--quiet', 'develop');
  run(work, 'push', '--quiet', 'origin', 'develop');
  run(work, 'checkout', '--quiet', 'develop');
  return { env, work, git: (...args) => run(work, ...args) };
}

function client(env: NodeJS.ProcessEnv): GitflowClient {
  // develop may report the previous release, so accept this checkout's version.
  return new GitflowClient({ cliPath: CLI, env, minCliVersion: CLI_VERSION, timeoutMs: 60_000 });
}

describe('GitflowClient against the real CLI', () => {
  it('reads the status, then starts a work branch', async () => {
    const { env, work } = createRepository();
    const gitflow = client(env);

    const status = await gitflow.status(work);
    // Windows: Git Bash prints C:/Users/runneradmin/... (and /c/... for
    // gitCommonDir); the client returns the long native form Node.js uses.
    const root = realpathSync.native(work);
    expect(status.cliVersion).toBe(CLI_VERSION);
    expect(status.repoRoot).toBe(root);
    expect(status.gitDir).toBe(path.join(root, '.git'));
    expect(status.gitCommonDir).toBe(path.join(root, '.git'));
    expect(status.branch).toBe('develop');
    expect(status.branchType).toBe('develop');
    expect(status.version).toEqual({ current: '1.4.2', file: 'VERSION', adapter: 'text' });
    expect(status.next).toEqual({ release: '1.5.0', majorRelease: '2.0.0', hotfix: '1.4.3' });
    expect(status.actions?.startWork).toEqual({ available: true, reason: null });

    const started = await gitflow.start(work, { type: 'feat', name: 'x' });
    expect(started).toMatchObject({ branch: 'feat/x', type: 'feat', base: 'origin/develop', pushed: false });
  });

  it('reports a rejected command as GitflowCommandError with the CLI message', async () => {
    const { env, work, git } = createRepository();
    git('branch', '--quiet', 'feat/x');

    const error = await client(env)
      .start(work, { type: 'feat', name: 'x' })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(GitflowCommandError);
    expect((error as GitflowCommandError).exitCode).toBe(1);
    expect((error as GitflowCommandError).message).toMatch(/feat\/x/);
  });
});
