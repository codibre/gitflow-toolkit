import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CliVersionError } from '../src/errors.js';
import { compareVersions, MIN_CLI_VERSION, parseVersion, VersionChecker } from '../src/version.js';
import { BASH, FAKE_CLI, readLog, tempDir } from './fake.js';

describe('parseVersion and compareVersions', () => {
  it('parses X.Y.Z, ignoring surrounding whitespace', () => {
    expect(parseVersion('0.4.0\n')).toEqual([0, 4, 0]);
  });

  it.each(['', 'garbage', '1.2', '1.2.3-rc.1', 'v1.2.3', '01.2.3'])('rejects %j', (text) => {
    expect(parseVersion(text)).toBeUndefined();
  });

  it('compares numerically', () => {
    expect(compareVersions([0, 10, 0], [0, 9, 0])).toBeGreaterThan(0);
    expect(compareVersions([0, 3, 0], [0, 4, 0])).toBeLessThan(0);
    expect(compareVersions([1, 0, 0], [1, 0, 0])).toBe(0);
  });
});

describe('MIN_CLI_VERSION', () => {
  it('matches gitflowToolkit.minCliVersion in package.json', () => {
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      gitflowToolkit: { minCliVersion: string };
    };

    expect(MIN_CLI_VERSION).toBe(manifest.gitflowToolkit.minCliVersion);
  });
});

describe('VersionChecker', () => {
  function checker(version: string, log: string): VersionChecker {
    return new VersionChecker({ env: { ...process.env, FAKE_GITFLOW_VERSION: version, FAKE_GITFLOW_LOG: log } });
  }

  it('accepts a CLI at or above the minimum', async () => {
    const log = path.join(tempDir(), 'log');

    await expect(checker('0.10.0', log).check(BASH, FAKE_CLI, '0.9.0')).resolves.toBe('0.10.0');
    await expect(checker('0.4.0', log).check(BASH, FAKE_CLI, '0.4.0')).resolves.toBe('0.4.0');
  });

  it('rejects an older CLI naming both versions', async () => {
    const error = await checker('0.3.0', path.join(tempDir(), 'log'))
      .check(BASH, FAKE_CLI, '0.4.0')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(CliVersionError);
    expect((error as CliVersionError).found).toBe('0.3.0');
    expect((error as CliVersionError).required).toBe('0.4.0');
    expect((error as CliVersionError).cliPath).toBe(FAKE_CLI);
  });

  it('rejects output that is not a version', async () => {
    const error = await checker('garbage', path.join(tempDir(), 'log'))
      .check(BASH, FAKE_CLI, '0.4.0')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(CliVersionError);
    expect((error as CliVersionError).found).toBe('garbage');
  });

  it('runs --version once per CLI path', async () => {
    const log = path.join(tempDir(), 'log');
    const versions = checker('1.0.0', log);

    await Promise.all([
      versions.check(BASH, FAKE_CLI, '0.4.0'),
      versions.check(BASH, FAKE_CLI, '0.4.0'),
    ]);
    await versions.check(BASH, FAKE_CLI, '0.4.0');

    const runs = readLog(log);
    expect(runs).toHaveLength(1);
    expect(runs[0]?.args).toEqual(['--version']);
  });

  it('checks again after a failure, e.g. once the CLI was updated', async () => {
    const log = path.join(tempDir(), 'log');
    const versions = checker('0.3.0', log);

    await expect(versions.check(BASH, FAKE_CLI, '0.4.0')).rejects.toBeInstanceOf(CliVersionError);
    await expect(versions.check(BASH, FAKE_CLI, '0.4.0')).rejects.toBeInstanceOf(CliVersionError);

    expect(readLog(log)).toHaveLength(2);
  });
});
