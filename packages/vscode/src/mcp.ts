import path from 'node:path';
import { type Disposable, Emitter, type Event } from './events';

// The MCP server definition API arrived in VS Code 1.101, above
// engines.vscode (^1.85.0) and the @types/vscode the extension builds with,
// so these local types mirror the parts of it the extension uses
// (@types/vscode 1.101: lm.registerMcpServerDefinitionProvider,
// McpStdioServerDefinition, McpServerDefinitionProvider). The API is found
// at runtime; editors without it (older VS Code, maybe Cursor) skip it.

/** Matches `contributes.mcpServerDefinitionProviders[].id` in package.json. */
export const MCP_PROVIDER_ID = 'gitflow-toolkit.mcp';
const LABEL = 'Gitflow';

export type McpServerDefinitionLike = object;

/** vscode.Event: VS Code may pass thisArgs and a disposables array. */
export type VscodeEvent<T> = (listener: (value: T) => unknown, thisArgs?: unknown, disposables?: Disposable[]) => Disposable;

export interface McpServerDefinitionProviderLike {
  readonly onDidChangeMcpServerDefinitions?: VscodeEvent<void>;
  provideMcpServerDefinitions(token: unknown): McpServerDefinitionLike[] | Promise<McpServerDefinitionLike[]>;
}

export type McpStdioServerDefinitionConstructor = new (
  label: string,
  command: string,
  args: string[],
  env: Record<string, string | number | null>,
  version?: string,
) => McpServerDefinitionLike;

export interface McpApi {
  registerMcpServerDefinitionProvider(id: string, provider: McpServerDefinitionProviderLike): Disposable;
  McpStdioServerDefinition: McpStdioServerDefinitionConstructor;
}

/** The MCP API of the `vscode` module, or undefined when the editor does not have it. */
export function mcpApi(vscodeModule: unknown): McpApi | undefined {
  const candidate = vscodeModule as {
    lm?: { registerMcpServerDefinitionProvider?: unknown };
    McpStdioServerDefinition?: unknown;
  };
  const register = candidate.lm?.registerMcpServerDefinitionProvider;
  const definition = candidate.McpStdioServerDefinition;
  if (typeof register !== 'function' || typeof definition !== 'function') {
    return undefined;
  }
  return {
    registerMcpServerDefinitionProvider: (id, provider) => register.call(candidate.lm, id, provider) as Disposable,
    McpStdioServerDefinition: definition as McpStdioServerDefinitionConstructor,
  };
}

export interface McpRegistrationOptions {
  extensionPath: string;
  /** Extension version: the editor refreshes the tools when it changes. */
  version: string;
  /** The editor's executable, run as Node.js (process.execPath). */
  execPath: string;
  /** The CLI the extension runs (gitflow.cliPath, else the bundled copy). */
  cli(): string | undefined;
  bash(): string | undefined;
  /** Repository roots of the workspace: the only folders the server may run in. */
  roots(): readonly string[];
  /** Fires when cli, bash or roots may have changed. */
  onDidChange: Event<void>;
  log(line: string): void;
}

export interface McpRegistration extends Disposable {
  /** The registered provider (extension host tests). */
  readonly provider: McpServerDefinitionProviderLike;
}

/**
 * Registers the bundled MCP server (dist/mcp.js) with the editor, run by
 * the editor's own Node.js so users need no Node.js install. Returns
 * undefined, after one log line, when the editor has no MCP API.
 */
export function registerMcpServer(api: McpApi | undefined, options: McpRegistrationOptions): McpRegistration | undefined {
  if (api === undefined) {
    options.log('This editor has no MCP server definition API (VS Code 1.101+): the gitflow MCP server is not registered.');
    return undefined;
  }
  const changed = new Emitter<void>();
  const onDidChangeMcpServerDefinitions: VscodeEvent<void> = (listener, thisArgs, disposables) => {
    const subscription = changed.event(() => listener.call(thisArgs));
    disposables?.push(subscription);
    return subscription;
  };
  const forward = options.onDidChange(() => changed.fire());
  const provider: McpServerDefinitionProviderLike = {
    onDidChangeMcpServerDefinitions,
    provideMcpServerDefinitions: () => {
      const roots = options.roots();
      if (roots.length === 0) {
        return [];
      }
      return [
        new api.McpStdioServerDefinition(LABEL, options.execPath, serverArguments(options, roots), { ELECTRON_RUN_AS_NODE: '1' }, options.version),
      ];
    },
  };
  const registration = api.registerMcpServerDefinitionProvider(MCP_PROVIDER_ID, provider);
  options.log(`Registered the gitflow MCP server for VS Code (provider ${MCP_PROVIDER_ID}).`);
  return {
    provider,
    dispose: () => {
      forward.dispose();
      registration.dispose();
      changed.dispose();
    },
  };
}

function serverArguments(options: McpRegistrationOptions, roots: readonly string[]): string[] {
  const args = [path.join(options.extensionPath, 'dist', 'mcp.js')];
  const cli = options.cli();
  if (cli !== undefined) {
    args.push('--cli', cli);
  }
  const bash = options.bash();
  if (bash !== undefined) {
    args.push('--bash', bash);
  }
  for (const root of roots) {
    args.push('--root', root);
  }
  return args;
}
