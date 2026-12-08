import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { bundledCliPath, clientOptions, parseArguments, UsageError } from '../src/options.js';

describe('parseArguments', () => {
  it('collects every --root, --cli and --bash', () => {
    expect(parseArguments(['--root', '/a', '--root=/b', '--cli', '/x/bin/gitflow', '--bash', '/bin/bash'])).toEqual({
      roots: ['/a', '/b'],
      cli: '/x/bin/gitflow',
      bash: '/bin/bash',
      help: false,
      version: false,
    });
  });

  it('has no roots by default, and reads --help and --version', () => {
    expect(parseArguments([])).toEqual({ roots: [], cli: undefined, bash: undefined, help: false, version: false });
    expect(parseArguments(['--help']).help).toBe(true);
    expect(parseArguments(['-h']).help).toBe(true);
    expect(parseArguments(['--version']).version).toBe(true);
  });

  it('rejects unknown options and positional arguments', () => {
    expect(() => parseArguments(['--nope'])).toThrow(UsageError);
    expect(() => parseArguments(['/repo'])).toThrow(UsageError);
    expect(() => parseArguments(['--root'])).toThrow(UsageError);
  });
});

describe('clientOptions', () => {
  const args = { roots: [], cli: undefined, bash: undefined, help: false, version: false };

  it('prefers --cli, then GITFLOW_CLI, and always passes the bundled copy as the fallback before PATH', () => {
    expect(clientOptions({ ...args, cli: '/flag/gitflow' }, { GITFLOW_CLI: '/env/gitflow' }, '/pkg/cli/bin/gitflow')).toMatchObject({
      cliPath: '/flag/gitflow',
      bundledCliPath: '/pkg/cli/bin/gitflow',
    });
    expect(clientOptions(args, { GITFLOW_CLI: '/env/gitflow' }, undefined)).toMatchObject({ cliPath: '/env/gitflow', bundledCliPath: undefined });
    expect(clientOptions(args, { GITFLOW_CLI: '' }, undefined).cliPath).toBeUndefined();
  });

  it('passes bash, the environment, the minimum CLI version and a timeout', () => {
    const env = { PATH: '/usr/bin' };

    expect(clientOptions({ ...args, bash: '/git/bin/bash.exe' }, env, undefined, '0.4.0')).toEqual({
      cliPath: undefined,
      bundledCliPath: undefined,
      bashPath: '/git/bin/bash.exe',
      minCliVersion: '0.4.0',
      timeoutMs: 120_000,
      env,
    });
  });
});

describe('bundledCliPath', () => {
  it('is cli/bin/gitflow next to the directory of the script, when it exists', () => {
    const pkg = mkdtempSync(path.join(tmpdir(), 'gitflow-mcp-bundled-'));
    mkdirSync(path.join(pkg, 'dist'));

    expect(bundledCliPath(path.join(pkg, 'dist'))).toBeUndefined();

    mkdirSync(path.join(pkg, 'cli', 'bin'), { recursive: true });
    writeFileSync(path.join(pkg, 'cli', 'bin', 'gitflow'), '#!/usr/bin/env bash\n');
    expect(bundledCliPath(path.join(pkg, 'dist'))).toBe(path.join(pkg, 'cli', 'bin', 'gitflow'));
  });
});
