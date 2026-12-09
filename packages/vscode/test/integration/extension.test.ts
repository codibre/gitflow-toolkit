import { strict as assert } from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import * as vscode from 'vscode';
import type { GitflowExtensionApi } from '../../src/extension';
import type { Notifier, PickItem, Prompter } from '../../src/ports';
import { test } from './harness';

const COMMANDS = [
  'gitflow.status.refresh',
  'gitflow.start.work',
  'gitflow.start.release',
  'gitflow.start.hotfix',
  'gitflow.finish',
  'gitflow.sync',
  'gitflow.tag',
  'gitflow.openPullRequest',
  'gitflow.showOutput',
];

const [repoA = '', repoB = ''] = JSON.parse(process.env.GITFLOW_TEST_FOLDERS ?? '[]') as string[];

async function extensionApi(): Promise<GitflowExtensionApi> {
  const extension = vscode.extensions.getExtension<GitflowExtensionApi>('codibre.gitflow-toolkit');
  assert.ok(extension, 'extension codibre.gitflow-toolkit is installed');
  const api = await extension.activate();
  await api.ready();
  return api;
}

/** Every CLI run recorded by the fake CLI: cwd and argv. */
function cliRuns(): { cwd: string; args: string[] }[] {
  const log = process.env.FAKE_GITFLOW_LOG ?? '';
  if (!existsSync(log)) {
    return [];
  }
  const runs: { cwd: string; args: string[] }[] = [];
  for (const line of readFileSync(log, 'utf8').split('\n')) {
    if (line.startsWith('cwd=')) {
      runs.push({ cwd: line.slice(4), args: [] });
    } else if (line.startsWith('arg=')) {
      runs.at(-1)?.args.push(line.slice(4));
    }
  }
  return runs;
}

/** Answers prompts from queues: picks by label prefix, inputs and confirmations in order. */
function scriptedPrompter(answers: { picks?: string[]; inputs?: string[]; confirms?: boolean[] }): Prompter {
  const picks = [...(answers.picks ?? [])];
  const inputs = [...(answers.inputs ?? [])];
  const confirms = [...(answers.confirms ?? [])];
  return {
    pick: <T>(items: readonly PickItem<T>[]) => {
      const wanted = picks.shift();
      return Promise.resolve(wanted === undefined ? undefined : items.find((item) => item.label.startsWith(wanted))?.value);
    },
    input: (options) => {
      const value = inputs.shift();
      assert.equal(value === undefined ? undefined : options.validate(value), undefined, `input ${String(value)} is valid`);
      return Promise.resolve(value);
    },
    confirm: () => Promise.resolve(confirms.shift() ?? false),
  };
}

const notifications: string[] = [];
const silentNotifier: Notifier = {
  info: (message) => Promise.resolve(void notifications.push(message)),
  warn: (message) => Promise.resolve(void notifications.push(message)),
  error: (message) => Promise.resolve(void notifications.push(message)),
};

test('activates and registers every command', async () => {
  await extensionApi();
  const registered = new Set(await vscode.commands.getCommands(true));

  assert.deepEqual(
    COMMANDS.filter((command) => !registered.has(command)),
    [],
  );
});

test('contributes the Gitflow container with the Status, Actions and Worktrees views', () => {
  const manifest = vscode.extensions.getExtension('codibre.gitflow-toolkit')?.packageJSON as {
    contributes: { viewsContainers: { activitybar: { id: string }[] }; views: Record<string, { id: string }[]> };
  };

  assert.deepEqual(manifest.contributes.viewsContainers.activitybar.map((container) => container.id), ['gitflow']);
  assert.deepEqual(manifest.contributes.views.gitflow?.map((view) => view.id), ['gitflow.status', 'gitflow.actions', 'gitflow.worktrees']);
});

test('shows one repository node per workspace folder repository', async () => {
  const api = await extensionApi();

  assert.deepEqual(
    api.repositories().map((repository) => repository.root),
    [repoA, repoB],
  );
  const tree = api.statusTree();
  assert.deepEqual(
    tree.map((node) => node.label),
    ['repo-a', 'repo b'],
  );
  assert.equal(tree[0]?.description, 'feat/login (feat)');
  assert.ok(tree[0]?.children?.some((node) => node.label === 'Next release' && node.description === '1.5.0'));
  assert.equal(api.actionsTree()[1]?.children?.find((node) => node.label === 'Start release')?.tooltip, 'not on develop');
});

test('gitflow.start.work runs start feat <name> --json in the chosen repository', async () => {
  const api = await extensionApi();
  api.overridePorts({ prompter: scriptedPrompter({ picks: ['repo-a', 'feat'], inputs: ['my-branch'] }), notifier: silentNotifier });
  try {
    await vscode.commands.executeCommand('gitflow.start.work');
  } finally {
    api.overridePorts({});
  }

  const run = cliRuns().find((entry) => entry.args[0] === 'start');
  assert.deepEqual(run, { cwd: repoA, args: ['start', 'feat', 'my-branch', '--json'] });
  assert.ok(notifications.includes('Gitflow: Started feat/my-branch from origin/develop.'), notifications.join(' | '));
});

test('a command invoked from a node runs in that repository without asking', async () => {
  const api = await extensionApi();
  api.overridePorts({ prompter: scriptedPrompter({ picks: ['docs'], inputs: ['readme'] }), notifier: silentNotifier });
  try {
    await vscode.commands.executeCommand('gitflow.start.work', { repoRoot: repoB });
  } finally {
    api.overridePorts({});
  }

  const run = cliRuns().filter((entry) => entry.args[0] === 'start').at(-1);
  assert.deepEqual(run, { cwd: repoB, args: ['start', 'docs', 'readme', '--json'] });
});

test('a cancelled confirmation runs nothing', async () => {
  const api = await extensionApi();
  const before = cliRuns().length;
  api.overridePorts({ prompter: scriptedPrompter({ confirms: [false] }), notifier: silentNotifier });
  try {
    await vscode.commands.executeCommand('gitflow.finish', { repoRoot: repoA });
  } finally {
    api.overridePorts({});
  }

  assert.deepEqual(
    cliRuns()
      .slice(before)
      .filter((entry) => entry.args[0] === 'finish'),
    [],
  );
});
