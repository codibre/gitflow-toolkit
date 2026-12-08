import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { strict as assert } from 'node:assert';
import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';
import type { GitflowExtensionApi } from '../../src/extension';
import { test } from './harness';

const extensionDir = process.env.GITFLOW_TEST_EXTENSION_DIR ?? '';
const repo = process.env.GITFLOW_TEST_REPO ?? '';

async function extensionApi(): Promise<{ extension: vscode.Extension<GitflowExtensionApi>; api: GitflowExtensionApi }> {
  const extension = vscode.extensions.getExtension<GitflowExtensionApi>('codibre.gitflow-toolkit');
  assert.ok(extension, 'extension codibre.gitflow-toolkit is installed');
  const api = await extension.activate();
  await api.ready();
  return { extension, api };
}

test('runs from the installed package', async () => {
  const { extension } = await extensionApi();

  assert.equal(realpathSync(extension.extensionPath), realpathSync(extensionDir));
});

test('restores the executable bit of the bundled CLI', async () => {
  await extensionApi();
  if (process.platform === 'win32') {
    return;
  }

  for (const file of ['cli/bin/gitflow', 'cli/adapters/text']) {
    assert.equal(statSync(path.join(extensionDir, file)).mode & 0o111, 0o111, `${file} is executable`);
  }
});

test('reads the status with the bundled CLI when gitflow is not on PATH and not configured', async () => {
  const { api } = await extensionApi();

  assert.deepEqual(
    api.repositories().map((repository) => realpathSync(repository.root)),
    [realpathSync(repo)],
  );
  const [root] = api.statusTree();
  const rows = (root?.children ?? []).map((child) => `${child.label}: ${String(child.description ?? '')}`);
  assert.ok(!rows.some((row) => row.startsWith('Status failed')), rows.join('\n'));
  assert.ok(rows.includes('Branch: main (main)'), rows.join('\n'));
  const cli = root?.children?.find((child) => child.label === 'gitflow CLI');
  assert.match(String(cli?.description), / \(bundled\)$/);
  assert.equal(realpathSync(String(cli?.tooltip)), realpathSync(path.join(extensionDir, 'cli/bin/gitflow')));
});

test('the packaged MCP server runs the bundled CLI', async () => {
  const { api } = await extensionApi();
  const definitions = api.mcpServerDefinitions();
  if (definitions === undefined) {
    return; // VS Code without the MCP API (before 1.101).
  }
  const [definition] = (await definitions) as { command: string; args: string[]; env: Record<string, string | number | null> }[];
  assert.ok(definition);
  assert.equal(definition.args[0], path.join(extensionDir, 'dist', 'mcp.js'));

  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries({ ...process.env, ...definition.env })) {
    if (typeof value === 'string') {
      env[key] = value;
    }
  }
  const client = new Client({ name: 'packaged-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: definition.command, args: definition.args, env, stderr: 'pipe' }));
  try {
    const result = (await client.callTool({ name: 'gitflow_status', arguments: {} })) as {
      isError?: boolean;
      content: { text?: string }[];
      structuredContent?: { branch?: string };
    };
    assert.equal(result.isError, undefined, result.content[0]?.text);
    assert.equal(result.structuredContent?.branch, 'main');
  } finally {
    await client.close();
  }
});
