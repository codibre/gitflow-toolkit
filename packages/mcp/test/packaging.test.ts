import { MIN_CLI_VERSION } from '@codibre/gitflow-toolkit-client';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const PACKAGE = fileURLToPath(new URL('..', import.meta.url));
const ROOT = path.resolve(PACKAGE, '../..');
const manifest = JSON.parse(readFileSync(path.join(PACKAGE, 'package.json'), 'utf8')) as {
  name: string;
  bin: Record<string, string>;
  dependencies?: Record<string, string>;
  gitflowToolkit: { minCliVersion: string };
};

describe('npm package', () => {
  it('starts with npx through its only bin, named after the package', () => {
    expect(manifest.name).toBe('@codibre/gitflow-toolkit-mcp');
    expect(manifest.bin).toEqual({ 'gitflow-toolkit-mcp': 'dist/bin.cjs' });
  });

  it('has no runtime dependencies: the server is bundled', () => {
    expect(manifest.dependencies ?? {}).toEqual({});
  });

  it('requires the same minimum CLI as the client', () => {
    expect(manifest.gitflowToolkit.minCliVersion).toBe(MIN_CLI_VERSION);
  });

  it('ships the repository LICENSE', () => {
    expect(readFileSync(path.join(PACKAGE, 'LICENSE'), 'utf8')).toBe(readFileSync(path.join(ROOT, 'LICENSE'), 'utf8'));
  });
});
