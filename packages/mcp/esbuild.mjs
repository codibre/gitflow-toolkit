// Bundles the stdio server, the client and the MCP SDK into one CommonJS file
// with a shebang, so the npm package has no runtime dependencies. The VS Code
// extension bundles the same entry point into its dist/mcp.js.
//   node esbuild.mjs [--outfile <file>]   (from packages/mcp)
import { build } from 'esbuild';
import { chmodSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
const { values } = parseArgs({ options: { outfile: { type: 'string', default: 'dist/bin.cjs' } } });

await build({
  entryPoints: ['src/bin.ts'],
  outfile: values.outfile,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  // engines.node of this package; VS Code 1.101+ (the MCP API) runs Node.js 22.
  target: 'node20',
  banner: { js: '#!/usr/bin/env node' },
  define: {
    PACKAGE_VERSION: JSON.stringify(manifest.version),
    MIN_CLI_VERSION: JSON.stringify(manifest.gitflowToolkit.minCliVersion),
  },
  logLevel: 'warning',
});
// Runnable directly (npm also marks bin files executable on install).
chmodSync(values.outfile, 0o755);
