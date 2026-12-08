import type { GitflowClientOptions } from '@codibre/gitflow-toolkit-client';
import { statSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

export interface ServerArguments {
  /** Folders the tools may run in; the working directory when empty. */
  roots: string[];
  cli: string | undefined;
  bash: string | undefined;
  help: boolean;
  version: boolean;
}

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'UsageError';
  }
}

/** Seconds a gitflow command may run, as in the VS Code extension. */
const TIMEOUT_MS = 120_000;

export const USAGE = `Usage: gitflow-toolkit-mcp [--root <folder>]... [--cli <path>] [--bash <path>]

MCP server (stdio) exposing gitflow-toolkit as tools.

  --root <folder>  folder the tools may run in (repeatable); default: the working directory
  --cli <path>     bin/gitflow to run; default: $GITFLOW_CLI, the CLI bundled with this
                   package, then gitflow on PATH
  --bash <path>    bash that runs the CLI (Windows: Git for Windows' bash.exe)
  --version        print the server version
  -h, --help       print this help
`;

export function parseArguments(argv: readonly string[]): ServerArguments {
  try {
    const { values } = parseArgs({
      args: [...argv],
      options: {
        root: { type: 'string', multiple: true },
        cli: { type: 'string' },
        bash: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean' },
      },
      strict: true,
      allowPositionals: false,
    });
    return {
      roots: values.root ?? [],
      cli: values.cli,
      bash: values.bash,
      help: values.help ?? false,
      version: values.version ?? false,
    };
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}

/**
 * The client options: the CLI from `--cli`, else `GITFLOW_CLI`; the copy
 * bundled with the package before PATH.
 */
export function clientOptions(
  args: ServerArguments,
  env: NodeJS.ProcessEnv,
  bundled: string | undefined,
  minCliVersion?: string,
): GitflowClientOptions {
  return {
    cliPath: args.cli ?? nonEmpty(env.GITFLOW_CLI),
    bundledCliPath: bundled,
    bashPath: args.bash,
    minCliVersion,
    timeoutMs: TIMEOUT_MS,
    env,
  };
}

/** `cli/bin/gitflow` next to the script's directory (`dist/`), when the package ships one. */
export function bundledCliPath(scriptDirectory: string): string | undefined {
  const cli = path.join(scriptDirectory, '..', 'cli', 'bin', 'gitflow');
  try {
    return statSync(cli).isFile() ? cli : undefined;
  } catch {
    return undefined;
  }
}

function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value.trim() === '' ? undefined : value;
}
