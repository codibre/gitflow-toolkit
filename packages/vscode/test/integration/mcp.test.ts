import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { strict as assert } from 'node:assert';
import path from 'node:path';
import * as vscode from 'vscode';
import type { GitflowExtensionApi } from '../../src/extension';
import { test } from './harness';

const [repoA = '', repoB = ''] = JSON.parse(process.env.GITFLOW_TEST_FOLDERS ?? '[]') as string[];

interface StdioDefinition {
  label: string;
  command: string;
  args: string[];
  env: Record<string, string | number | null>;
}

async function extensionApi(): Promise<{ api: GitflowExtensionApi; extensionPath: string }> {
  const extension = vscode.extensions.getExtension<GitflowExtensionApi>('codibre.gitflow-toolkit');
  assert.ok(extension, 'extension codibre.gitflow-toolkit is installed');
  const api = await extension.activate();
  await api.ready();
  return { api, extensionPath: extension.extensionPath };
}

const hasMcpApi = typeof (vscode as unknown as { lm?: { registerMcpServerDefinitionProvider?: unknown } }).lm?.registerMcpServerDefinitionProvider === 'function';

test(`MCP server registration ${hasMcpApi ? 'defines the bundled server' : 'is skipped without the MCP API'} (VS Code ${vscode.version})`, async () => {
  const { api, extensionPath } = await extensionApi();
  const definitions = api.mcpServerDefinitions();

  if (!hasMcpApi) {
    assert.equal(definitions, undefined);
    return;
  }
  const [definition, ...others] = ((await definitions) ?? []) as StdioDefinition[];
  assert.equal(others.length, 0);
  assert.ok(definition instanceof (vscode as unknown as { McpStdioServerDefinition: new () => object }).McpStdioServerDefinition);
  assert.equal(definition.label, 'Gitflow');
  assert.equal(definition.command, process.execPath);
  assert.deepEqual(definition.env, { ELECTRON_RUN_AS_NODE: '1' });
  assert.deepEqual(definition.args, [
    path.join(extensionPath, 'dist', 'mcp.js'),
    '--cli',
    path.join(extensionPath, 'test/fixtures/fake-gitflow'),
    '--root',
    repoA,
    '--root',
    repoB,
  ]);
});

if (hasMcpApi) {
  test('the defined MCP server starts with the editor executable, lists the tools and reads the status', async () => {
    const { api } = await extensionApi();
    const [definition] = ((await api.mcpServerDefinitions()) ?? []) as StdioDefinition[];
    assert.ok(definition);

    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries({ ...process.env, ...definition.env })) {
      if (typeof value === 'string') {
        env[key] = value;
      }
    }
    const client = new Client({ name: 'extension-host-test', version: '1.0.0' });
    await client.connect(new StdioClientTransport({ command: definition.command, args: definition.args, env, stderr: 'pipe' }));
    try {
      const { tools } = await client.listTools();
      assert.deepEqual(tools.map((tool) => tool.name).sort(), ['gitflow_finish', 'gitflow_start', 'gitflow_status', 'gitflow_sync', 'gitflow_tag']);

      const result = (await client.callTool({ name: 'gitflow_status', arguments: { repository: repoA } })) as {
        isError?: boolean;
        structuredContent?: { repoRoot?: string; branch?: string };
      };
      assert.equal(result.isError, undefined);
      assert.equal(result.structuredContent?.repoRoot, repoA);
      assert.equal(result.structuredContent?.branch, 'feat/login');
    } finally {
      await client.close();
    }
  });
}
