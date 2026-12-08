import { chmodSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cliSource, prepareBundledCli } from '../../src/bundledCli';

const posix = process.platform !== 'win32';

/** An installed extension directory with the bundled CLI, every file at `mode`. */
function extensionDir(mode: number): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'gitflow-bundled-cli-'));
  for (const file of ['cli/bin/gitflow', 'cli/adapters/text', 'cli/adapters/node', 'cli/adapters/node.js', 'cli/lib/core.sh']) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), '#!/usr/bin/env bash\n');
    chmodSync(path.join(dir, file), mode);
  }
  return dir;
}

function modeOf(dir: string, file: string): number {
  return statSync(path.join(dir, file)).mode & 0o777;
}

describe('prepareBundledCli', () => {
  it('returns the bundled bin/gitflow', () => {
    const dir = extensionDir(0o755);

    expect(prepareBundledCli(dir)).toBe(path.join(dir, 'cli', 'bin', 'gitflow'));
  });

  it('returns undefined when the extension has no bundled CLI (run from source)', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'gitflow-bundled-cli-'));

    expect(prepareBundledCli(dir)).toBeUndefined();
  });

  it.runIf(posix)('restores the executable bit of the command and the adapters', () => {
    const dir = extensionDir(0o644);
    const log: string[] = [];

    prepareBundledCli(dir, { log: (line) => log.push(line) });

    expect(modeOf(dir, 'cli/bin/gitflow')).toBe(0o755);
    expect(modeOf(dir, 'cli/adapters/text')).toBe(0o755);
    expect(modeOf(dir, 'cli/adapters/node')).toBe(0o755);
    expect(modeOf(dir, 'cli/adapters/node.js')).toBe(0o644);
    expect(modeOf(dir, 'cli/lib/core.sh')).toBe(0o644);
    expect(log).toEqual([expect.stringContaining('executable')]);
  });

  it.runIf(posix)('leaves executable files alone and logs nothing', () => {
    const dir = extensionDir(0o755);
    const log: string[] = [];

    prepareBundledCli(dir, { log: (line) => log.push(line) });

    expect(log).toEqual([]);
  });

  it('does not touch modes on Windows', () => {
    const dir = extensionDir(0o644);
    const log: string[] = [];

    expect(prepareBundledCli(dir, { platform: 'win32', log: (line) => log.push(line) })).toBe(path.join(dir, 'cli', 'bin', 'gitflow'));
    expect(modeOf(dir, 'cli/bin/gitflow') & 0o111).toBe(0);
    expect(log).toEqual([]);
  });

  it.runIf(posix)('logs a mode it cannot restore and still returns the CLI', () => {
    const dir = extensionDir(0o644);
    const log: string[] = [];

    const cli = prepareBundledCli(dir, {
      log: (line) => log.push(line),
      chmod: () => {
        throw new Error('EROFS: read-only file system');
      },
    });

    expect(cli).toBe(path.join(dir, 'cli', 'bin', 'gitflow'));
    expect(log.join('\n')).toContain('EROFS');
  });
});

describe('cliSource', () => {
  it('tells the setting, the bundled copy and PATH apart', () => {
    const options = { cliPath: '/opt/gitflow/bin/gitflow', bundledCliPath: '/ext/cli/bin/gitflow' };

    expect(cliSource('/opt/gitflow/bin/gitflow', options)).toBe('setting');
    expect(cliSource('/ext/cli/bin/gitflow', options)).toBe('bundled');
    expect(cliSource('/usr/local/bin/gitflow', options)).toBe('path');
    expect(cliSource('/usr/local/bin/gitflow', {})).toBe('path');
  });

  it('compares Windows paths case-insensitively', () => {
    expect(cliSource('c:/Ext/cli/bin/gitflow', { bundledCliPath: 'C:\\ext\\cli\\bin\\gitflow' }, 'win32')).toBe('bundled');
  });
});
