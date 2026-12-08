// Bundles the extension (and, with --tests, the extension host suite) into
// CommonJS for the VS Code extension host. `vscode` is provided by the host.
// The MCP server the extension registers (dist/mcp.js) is the bundle of
// packages/mcp, built by that package's own esbuild.mjs.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  // VS Code 1.85 (engines.vscode) runs extensions on Node.js 18.
  target: 'node18',
  sourcemap: true,
  logLevel: 'warning',
  external: ['vscode'],
};

await build({
  ...common,
  entryPoints: ['src/extension.ts'],
  outfile: 'dist/extension.js',
});

execFileSync(process.execPath, ['esbuild.mjs', '--outfile', path.resolve('dist/mcp.js')], { cwd: path.resolve('../mcp'), stdio: 'inherit' });

if (process.argv.includes('--tests')) {
  await build({
    ...common,
    entryPoints: ['test/integration/run.ts', 'test/integration/index.ts', 'test/integration/runPackaged.ts', 'test/integration/packagedIndex.ts'],
    outdir: 'out/test/integration',
    external: ['vscode', '@vscode/test-electron'],
  });
}
