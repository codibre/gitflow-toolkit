import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Emitter } from '../../src/events';
import {
  type CursorMcpServerConfig,
  cursorMcpApi,
  MCP_PROVIDER_ID,
  mcpApi,
  type McpServerDefinitionProviderLike,
  registerMcpServer,
  type McpRegistrationOptions,
} from '../../src/mcp';

class FakeDefinition {
  constructor(
    readonly label: string,
    readonly command: string,
    readonly args: string[],
    readonly env: Record<string, string | number | null>,
    readonly version: string | undefined,
  ) {}
}

function fakeVscode() {
  const registered: { id: string; provider: McpServerDefinitionProviderLike }[] = [];
  let disposed = 0;
  return {
    registered,
    disposed: () => disposed,
    module: {
      McpStdioServerDefinition: FakeDefinition,
      lm: {
        registerMcpServerDefinitionProvider: (id: string, provider: McpServerDefinitionProviderLike) => {
          registered.push({ id, provider });
          return { dispose: () => void disposed++ };
        },
      },
    },
  };
}

function fakeCursor(failures: { register?: Error; unregister?: Error } = {}) {
  const servers = new Map<string, CursorMcpServerConfig>();
  const calls: string[] = [];
  return {
    servers,
    calls,
    module: {
      cursor: {
        mcp: {
          registerServer(config: CursorMcpServerConfig) {
            calls.push(`register ${config.name}`);
            if (failures.register !== undefined) {
              throw failures.register;
            }
            servers.set(config.name, config);
          },
          unregisterServer(name: string) {
            calls.push(`unregister ${name}`);
            if (failures.unregister !== undefined) {
              throw failures.unregister;
            }
            servers.delete(name);
          },
        },
      },
    },
  };
}

function options(overrides: Partial<McpRegistrationOptions> = {}): McpRegistrationOptions & { changes: Emitter<void>; lines: string[] } {
  const changes = new Emitter<void>();
  const lines: string[] = [];
  return {
    extensionPath: '/ext',
    version: '0.2.0',
    execPath: '/opt/code/code',
    cli: () => '/ext/cli/bin/gitflow',
    bash: () => undefined,
    roots: () => ['/work/a', '/work/b c'],
    onDidChange: changes.event,
    log: (line) => lines.push(line),
    changes,
    lines,
    ...overrides,
  };
}

describe('mcpApi', () => {
  it('finds the MCP server definition API when the editor has it', () => {
    expect(mcpApi(fakeVscode().module)).toBeDefined();
  });

  it('is undefined on editors without it (VS Code before 1.101)', () => {
    expect(mcpApi({})).toBeUndefined();
    expect(mcpApi({ lm: {} })).toBeUndefined();
    expect(mcpApi({ lm: { registerMcpServerDefinitionProvider: () => undefined } })).toBeUndefined();
  });
});

describe('registerMcpServer', () => {
  it('skips the registration and logs one line when the editor has neither MCP API', () => {
    const opts = options();

    expect(registerMcpServer({}, opts)).toBeUndefined();
    expect(opts.lines).toEqual(['This editor has no MCP server definition API (VS Code 1.101+): the gitflow MCP server is not registered.']);
  });

  it('registers one stdio server run by the editor’s own Node.js, with the CLI and the repositories as roots', async () => {
    const vscode = fakeVscode();
    const opts = options();

    const registration = registerMcpServer({ vscode: mcpApi(vscode.module) }, opts);

    expect(registration).toBeDefined();
    expect(vscode.registered.map((entry) => entry.id)).toEqual([MCP_PROVIDER_ID]);
    const definitions = await vscode.registered[0]?.provider.provideMcpServerDefinitions(undefined);
    expect(definitions).toEqual([
      new FakeDefinition(
        'Gitflow',
        '/opt/code/code',
        [path.join('/ext', 'dist', 'mcp.js'), '--cli', '/ext/cli/bin/gitflow', '--root', '/work/a', '--root', '/work/b c'],
        { ELECTRON_RUN_AS_NODE: '1' },
        '0.2.0',
      ),
    ]);
    expect(opts.lines).toEqual(['Registered the gitflow MCP server for VS Code (provider gitflow-toolkit.mcp).']);
  });

  it('passes bash when set and leaves --cli out when there is no CLI to pass', async () => {
    const vscode = fakeVscode();
    registerMcpServer({ vscode: mcpApi(vscode.module) }, options({ cli: () => undefined, bash: () => 'C:\\Git\\bin\\bash.exe', roots: () => ['/work/a'] }));

    const [definition] = ((await vscode.registered[0]?.provider.provideMcpServerDefinitions(undefined)) ?? []) as FakeDefinition[];

    expect(definition?.args).toEqual([path.join('/ext', 'dist', 'mcp.js'), '--bash', 'C:\\Git\\bin\\bash.exe', '--root', '/work/a']);
  });

  it('provides no server while the workspace has no repository', async () => {
    const vscode = fakeVscode();
    registerMcpServer({ vscode: mcpApi(vscode.module) }, options({ roots: () => [] }));

    expect(await vscode.registered[0]?.provider.provideMcpServerDefinitions(undefined)).toEqual([]);
  });

  it('tells the editor when the repositories or the settings change, and unregisters on dispose', () => {
    const vscode = fakeVscode();
    const opts = options();
    const registration = registerMcpServer({ vscode: mcpApi(vscode.module) }, opts);
    let fired = 0;
    vscode.registered[0]?.provider.onDidChangeMcpServerDefinitions?.(() => void fired++);

    opts.changes.fire();
    opts.changes.fire();
    expect(fired).toBe(2);

    registration?.dispose();
    expect(vscode.disposed()).toBe(1);
    opts.changes.fire();
    expect(fired).toBe(2);
  });
});

describe('cursorMcpApi', () => {
  it('finds Cursor’s MCP extension API when the editor has it', () => {
    expect(cursorMcpApi(fakeCursor().module)).toBeDefined();
  });

  it('is undefined on editors without it', () => {
    expect(cursorMcpApi({})).toBeUndefined();
    expect(cursorMcpApi({ cursor: {} })).toBeUndefined();
    expect(cursorMcpApi({ cursor: { mcp: { registerServer: () => undefined } } })).toBeUndefined();
  });
});

describe('registerMcpServer on Cursor', () => {
  it('prefers Cursor’s API when the editor has both, since Cursor lists no server registered through VS Code’s', () => {
    const vscode = fakeVscode();
    const cursor = fakeCursor();

    registerMcpServer({ vscode: mcpApi(vscode.module), cursor: cursorMcpApi(cursor.module) }, options());

    expect(vscode.registered).toEqual([]);
    expect(cursor.calls).toHaveLength(1);
  });

  it('registers the stdio server "gitflow" run by the editor’s own Node.js, with the CLI and the repositories as roots', () => {
    const cursor = fakeCursor();
    const opts = options();

    const registration = registerMcpServer({ cursor: cursorMcpApi(cursor.module) }, opts);

    expect(registration).toBeDefined();
    expect([...cursor.servers.values()]).toEqual([
      {
        name: 'gitflow',
        server: {
          command: '/opt/code/code',
          args: [path.join('/ext', 'dist', 'mcp.js'), '--cli', '/ext/cli/bin/gitflow', '--root', '/work/a', '--root', '/work/b c'],
          env: { ELECTRON_RUN_AS_NODE: '1' },
        },
      },
    ]);
    expect(opts.lines).toEqual(['Registered the gitflow MCP server for Cursor (server gitflow).']);
  });

  it('registers again with the new arguments when the repositories or the settings change', () => {
    const cursor = fakeCursor();
    let roots = ['/work/a'];
    const opts = options({ roots: () => roots });
    registerMcpServer({ cursor: cursorMcpApi(cursor.module) }, opts);

    roots = ['/work/a', '/work/c'];
    opts.changes.fire();

    expect(cursor.calls).toEqual(['register gitflow', 'unregister gitflow', 'register gitflow']);
    expect(cursor.servers.get('gitflow')?.server.args).toEqual([
      path.join('/ext', 'dist', 'mcp.js'),
      '--cli',
      '/ext/cli/bin/gitflow',
      '--root',
      '/work/a',
      '--root',
      '/work/c',
    ]);
  });

  it('registers no server while the workspace has no repository, and unregisters it when the last one goes away', () => {
    const cursor = fakeCursor();
    let roots: string[] = [];
    const opts = options({ roots: () => roots });
    registerMcpServer({ cursor: cursorMcpApi(cursor.module) }, opts);
    expect(cursor.calls).toEqual([]);

    roots = ['/work/a'];
    opts.changes.fire();
    roots = [];
    opts.changes.fire();

    expect(cursor.calls).toEqual(['register gitflow', 'unregister gitflow']);
    expect(cursor.servers.size).toBe(0);
  });

  it('unregisters the server on dispose and stops following changes', () => {
    const cursor = fakeCursor();
    const opts = options();
    const registration = registerMcpServer({ cursor: cursorMcpApi(cursor.module) }, opts);

    registration?.dispose();
    opts.changes.fire();

    expect(cursor.calls).toEqual(['register gitflow', 'unregister gitflow']);
    expect(cursor.servers.size).toBe(0);
  });

  it('logs the error instead of throwing when Cursor refuses the registration', () => {
    const cursor = fakeCursor({ register: new Error('boom') });
    const opts = options();

    const registration = registerMcpServer({ cursor: cursorMcpApi(cursor.module) }, opts);
    registration?.dispose();

    expect(opts.lines).toContain('Cursor did not register the gitflow MCP server: boom');
    expect(cursor.calls).toEqual(['register gitflow']);
  });

  it('logs the error instead of throwing when Cursor refuses to unregister', () => {
    const cursor = fakeCursor({ unregister: new Error('gone') });
    const opts = options();
    const registration = registerMcpServer({ cursor: cursorMcpApi(cursor.module) }, opts);

    expect(() => registration?.dispose()).not.toThrow();
    expect(opts.lines).toContain('Cursor did not unregister the gitflow MCP server: gone');
  });
});
