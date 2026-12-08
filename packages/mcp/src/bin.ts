// Entry point of the stdio MCP server, bundled by esbuild into dist/bin.cjs.
// stdout carries the protocol only: every log line goes to stderr.
import { GitflowClient } from '@codibre/gitflow-toolkit-client';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { bundledCliPath, clientOptions, parseArguments, USAGE, UsageError } from './options.js';
import { normalizeRoots, RootError } from './roots.js';
import { createServer } from './server.js';

// Replaced by esbuild with values from package.json.
declare const PACKAGE_VERSION: string;
declare const MIN_CLI_VERSION: string;

function log(line: string): void {
  process.stderr.write(`gitflow-toolkit-mcp: ${line}\n`);
}

async function main(): Promise<void> {
  const args = parseArguments(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(USAGE);
    return;
  }
  if (args.version) {
    process.stdout.write(`${PACKAGE_VERSION}\n`);
    return;
  }
  const roots = normalizeRoots(args.roots, process.cwd());
  const options = clientOptions(args, process.env, bundledCliPath(__dirname), MIN_CLI_VERSION);
  const client = new GitflowClient(options);

  const server = createServer({ gitflow: client, roots, version: PACKAGE_VERSION });
  await server.connect(new StdioServerTransport());
  log(`${PACKAGE_VERSION} running on stdio; roots: ${roots.join(', ')}`);

  // Report which CLI the tools will run; a failure is returned by every tool call.
  client.resolve().then(
    (resolved) => log(`using gitflow ${resolved.version}: ${resolved.cli}`),
    (error: unknown) => log(error instanceof Error ? error.message : String(error)),
  );
}

main().catch((error: unknown) => {
  if (error instanceof UsageError || error instanceof RootError) {
    log(error.message);
    process.stderr.write(USAGE);
    process.exit(2);
  }
  log(error instanceof Error ? (error.stack ?? error.message) : String(error));
  process.exit(1);
});
