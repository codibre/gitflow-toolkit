import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const packageRoot = path.resolve(__dirname, '../..');
const copyCli = path.join(packageRoot, 'scripts/copy-cli.mjs');
const posix = process.platform !== 'win32';

interface Manifest {
  name: string;
  publisher: string;
  version: string;
  files?: string[];
  scripts: Record<string, string>;
  icon?: string;
  gitflowToolkit: { minCliVersion: string };
}

const manifest = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8')) as Manifest;

/** A fake repository root with the files the CLI copy takes, plus some it must leave out. */
function fakeRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'gitflow-copy-cli-root-'));
  const write = (file: string, content: string, mode = 0o644): void => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
    chmodSync(path.join(root, file), mode);
  };
  write('bin/gitflow', '#!/usr/bin/env bash\necho gitflow\n', 0o755);
  write('lib/core.sh', 'core() { :; }\n');
  write('lib/commands/start.sh', 'start() { :; }\n');
  write('adapters/text', '#!/usr/bin/env bash\n', 0o755);
  write('adapters/node.js', 'module.exports = {};\n');
  write('VERSION', '1.2.3\n');
  write('LICENSE', 'MIT\n');
  write('package.json', '{}\n');
  write('test/core.bats', '@test x { :; }\n');
  return root;
}

function runCopy(root: string, out: string): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [copyCli, '--root', root, '--out', out], { encoding: 'utf8' });
}

function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
}

describe('copy-cli', () => {
  it('copies bin, lib, adapters, VERSION and LICENSE, and nothing else', () => {
    const out = path.join(mkdtempSync(path.join(tmpdir(), 'gitflow-copy-cli-out-')), 'cli');

    const result = runCopy(fakeRoot(), out);

    expect(result.status, String(result.stderr)).toBe(0);
    expect(listFiles(out)).toEqual(['LICENSE', 'VERSION', 'adapters/node.js', 'adapters/text', 'bin/gitflow', 'lib/commands/start.sh', 'lib/core.sh']);
  });

  it('replaces an earlier copy', () => {
    const out = path.join(mkdtempSync(path.join(tmpdir(), 'gitflow-copy-cli-out-')), 'cli');
    mkdirSync(path.join(out, 'lib'), { recursive: true });
    writeFileSync(path.join(out, 'lib/removed.sh'), 'stale\n');

    const result = runCopy(fakeRoot(), out);

    expect(result.status, String(result.stderr)).toBe(0);
    expect(existsSync(path.join(out, 'lib/removed.sh'))).toBe(false);
  });

  it.runIf(posix)('makes bin/gitflow and the adapters executable', () => {
    const root = fakeRoot();
    chmodSync(path.join(root, 'bin/gitflow'), 0o644);
    chmodSync(path.join(root, 'adapters/text'), 0o644);
    const out = path.join(mkdtempSync(path.join(tmpdir(), 'gitflow-copy-cli-out-')), 'cli');

    const result = runCopy(root, out);

    expect(result.status, String(result.stderr)).toBe(0);
    expect(statSync(path.join(out, 'bin/gitflow')).mode & 0o777).toBe(0o755);
    expect(statSync(path.join(out, 'adapters/text')).mode & 0o777).toBe(0o755);
    expect(statSync(path.join(out, 'lib/core.sh')).mode & 0o111).toBe(0);
  });

  it('refuses files with CRLF line endings, which bash cannot run', () => {
    const root = fakeRoot();
    writeFileSync(path.join(root, 'lib/core.sh'), 'core() {\r\n  :\r\n}\r\n');
    const out = path.join(mkdtempSync(path.join(tmpdir(), 'gitflow-copy-cli-out-')), 'cli');

    const result = runCopy(root, out);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('lib/core.sh');
    expect(result.stderr).toContain('CRLF');
  });

  it('fails when the repository root lacks part of the CLI', () => {
    const root = fakeRoot();
    const out = path.join(mkdtempSync(path.join(tmpdir(), 'gitflow-copy-cli-out-')), 'cli');

    const result = runCopy(path.join(root, 'lib'), out);

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('bin');
  });
});

describe('extension package manifest', () => {
  it('packages only the bundles (extension and MCP server), the CLI copy, media and the docs', () => {
    expect(manifest.files).toEqual(['dist/extension.js', 'dist/mcp.js', 'cli/**', 'media/**', 'README.md', 'CHANGELOG.md', 'LICENSE']);
  });

  it('bundles the CLI of the checkout before every vsce package or publish', () => {
    expect(manifest.scripts['vscode:prepublish']).toContain('scripts/copy-cli.mjs');
    expect(manifest.scripts['vscode:prepublish']).toContain('npm run build');
    expect(manifest.scripts.package).toContain('vsce package --no-dependencies');
    expect(manifest.scripts.package).toContain('scripts/check-vsix.mjs');
  });

  it('carries the repository LICENSE', () => {
    expect(readFileSync(path.join(packageRoot, 'LICENSE'), 'utf8')).toBe(readFileSync(path.resolve(packageRoot, '../../LICENSE'), 'utf8'));
  });

  it('has a README, a CHANGELOG and an icon rendered from media/gitflow.svg', () => {
    expect(manifest.icon).toBe('media/icon.png');
    for (const file of ['README.md', 'CHANGELOG.md']) {
      expect(existsSync(path.join(packageRoot, file)), file).toBe(true);
    }
    const check = spawnSync(process.execPath, [path.join(packageRoot, 'scripts/render-icon.mjs'), '--check'], { encoding: 'utf8' });
    expect(check.status, check.stderr).toBe(0);
  }, 30_000);
});
