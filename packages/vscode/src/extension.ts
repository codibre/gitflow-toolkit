import { GitflowClient, GitflowCommandError } from '@codibre/gitflow-toolkit-client';
import * as vscode from 'vscode';
import { targetRoot } from './actions';
import { cliSource, prepareBundledCli } from './bundledCli';
import type { CommandContext } from './commands/context';
import { finish, sync, tag } from './commands/finish';
import { openPullRequest, showActions } from './commands/navigation';
import { startHotfix, startRelease, startWork } from './commands/start';
import { addWorktree, addWorktreeToWorkspace, openWorktree, removeWorktree, revealWorktree } from './commands/worktree';
import { probeFolder } from './layout';
import { type GitApiLike, GitWatcher } from './gitWatcher';
import { RepositoryLock } from './lock';
import { cursorMcpApi, mcpApi, registerMcpServer } from './mcp';
import { editorPath } from './paths';
import { formatCommandEvent } from './output';
import type { GitflowApi, Notifier, Prompter, WorkspaceFolders } from './ports';
import { type Repository, RepositoryRegistry } from './repositories';
import { clientOptions, readSettings, type Settings, statusTimeoutMs } from './settings';
import { SetupErrorReporter } from './setupErrors';
import { statusBarModel } from './statusBar';
import { StatusStore } from './statusStore';
import { actionsTree } from './views/actionsTree';
import type { TreeNode } from './views/node';
import { type CliInfo, statusTree } from './views/statusTree';
import { NodeTreeProvider } from './views/treeProvider';
import { worktreesTree } from './views/worktreesTree';
import { vscodeNotifier, vscodeOpener, vscodeProgress, vscodePrompter } from './vscodePorts';

/**
 * Returned by `activate` for the extension host tests. Not a stable API.
 */
export interface GitflowExtensionApi {
  /** Settles when the latest scan of the workspace folders has finished. */
  ready(): Promise<void>;
  repositories(): readonly Repository[];
  statusTree(): TreeNode[];
  actionsTree(): TreeNode[];
  /** Definitions of the registered MCP server; undefined without VS Code's MCP API (older VS Code, Cursor). */
  mcpServerDefinitions(): Promise<object[]> | undefined;
  /** Replaces the prompts and notifications; undefined restores the editor's. */
  overridePorts(ports: { prompter?: Prompter | undefined; notifier?: Notifier | undefined }): void;
}

export function activate(context: vscode.ExtensionContext): GitflowExtensionApi {
  const output = vscode.window.createOutputChannel('Gitflow');
  context.subscriptions.push(output);

  let prompterOverride: Prompter | undefined;
  let notifierOverride: Notifier | undefined;
  const prompter: Prompter = {
    pick: (items, options) => (prompterOverride ?? vscodePrompter).pick(items, options),
    input: (options) => (prompterOverride ?? vscodePrompter).input(options),
    confirm: (message, detail, action) => (prompterOverride ?? vscodePrompter).confirm(message, detail, action),
  };
  const notifier: Notifier = {
    info: (message, ...actions) => (notifierOverride ?? vscodeNotifier).info(message, ...actions),
    warn: (message, ...actions) => (notifierOverride ?? vscodeNotifier).warn(message, ...actions),
    error: (message, ...actions) => (notifierOverride ?? vscodeNotifier).error(message, ...actions),
  };
  const setup = new SetupErrorReporter(notifier, vscodeOpener);

  // The client is recreated when the settings change; everything else
  // reaches it through `gitflow`.
  const minCliVersion = readMinCliVersion(context.extension.packageJSON);
  const bundledCliPath = prepareBundledCli(context.extensionPath, { log: (line) => output.appendLine(line) });
  let settings: Settings = currentSettings();
  let cli: CliInfo | undefined;
  let client = createClient();
  const gitflow: GitflowApi = {
    status: (cwd, options) => client.status(cwd, options),
    start: (cwd, request, options) => client.start(cwd, request, options),
    finish: (cwd, options) => client.finish(cwd, options),
    sync: (cwd, options) => client.sync(cwd, options),
    tag: (cwd, options) => client.tag(cwd, options),
    worktreeList: (cwd, options) => client.worktreeList(cwd, options),
    worktreeAdd: (cwd, request, options) => client.worktreeAdd(cwd, request, options),
    worktreeRemove: (cwd, request, options) => client.worktreeRemove(cwd, request, options),
  };

  const store = new StatusStore((root) => gitflow.status(root, { fetch: settings.statusFetch, timeoutMs: statusTimeoutMs(settings) }), {
    onError: (error) => setup.report(error),
  });
  const registry = new RepositoryRegistry(async (folder) => {
    try {
      const probe = await probeFolder(gitflow, folder, { timeoutMs: statusTimeoutMs(settings) });
      if (probe?.status !== undefined) {
        store.set(probe.status.repoRoot, probe.status);
      }
      return probe;
    } catch (error) {
      // A folder outside any repository fails with a command error (logged
      // with the run); setup errors are reported once.
      if (!setup.report(error) && !(error instanceof GitflowCommandError)) {
        output.appendLine(`Cannot read the gitflow status of ${folder}: ${error instanceof Error ? error.message : String(error)}`);
      }
      return undefined;
    }
  });
  context.subscriptions.push(store);

  // Workspace folders in VS Code terms (WT-XMGT open/add/reveal).
  const workspace: WorkspaceFolders = {
    openInNewWindow: async (path) => {
      await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(path), { forceNewWindow: true });
    },
    addToWorkspace: async (path) => {
      const start = vscode.workspace.workspaceFolders?.length ?? 0;
      vscode.workspace.updateWorkspaceFolders(start, 0, { uri: vscode.Uri.file(path) });
    },
    reveal: async (path) => {
      await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(path));
    },
    current: () => (vscode.workspace.workspaceFolders ?? []).filter((folder) => folder.uri.scheme === 'file').map((folder) => folder.uri.fsPath),
  };

  let scanning: Promise<unknown> = Promise.resolve();
  const rescan = (): Promise<unknown> => {
    const folders = (vscode.workspace.workspaceFolders ?? [])
      .filter((folder) => folder.uri.scheme === 'file')
      .map((folder) => folder.uri.fsPath);
    scanning = registry.update(folders);
    return scanning;
  };

  // Worktrees added or removed outside the extension (WT-EXT-07): watch
  // <commonDir>/worktrees of each group and rescan, debounced.
  const worktreeWatchers = new Map<string, vscode.Disposable>();
  let rescanTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleRescan = (): void => {
    clearTimeout(rescanTimer);
    rescanTimer = setTimeout(() => void rescan(), 500);
  };
  const watchWorktrees = (): void => {
    const wanted = new Set(registry.groups().map((group) => group.commonDir));
    for (const [dir, disposable] of worktreeWatchers) {
      if (!wanted.has(dir)) {
        disposable.dispose();
        worktreeWatchers.delete(dir);
      }
    }
    for (const dir of wanted) {
      if (!worktreeWatchers.has(dir)) {
        const fileWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir), 'worktrees/*'));
        fileWatcher.onDidCreate(scheduleRescan);
        fileWatcher.onDidDelete(scheduleRescan);
        worktreeWatchers.set(dir, fileWatcher);
      }
    }
  };
  context.subscriptions.push({
    dispose: () => {
      clearTimeout(rescanTimer);
      worktreeWatchers.forEach((disposable) => disposable.dispose());
    },
  });

  // Views and status bar.
  const stateOf = (root: string) => store.get(root);
  const ensureStatus = (root: string): void => store.ensure(root);
  const statusView = new NodeTreeProvider(() => statusTree(registry.list(), stateOf, cli), ensureStatus);
  const actionsView = new NodeTreeProvider(() => actionsTree(registry.list(), stateOf), ensureStatus);
  const worktreesView = new NodeTreeProvider(() => worktreesTree(registry.groups(), workspace.current()));
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.name = 'Gitflow';
  const renderStatusBar = (): void => {
    const model = statusBarModel(registry.list(), activeFilePath(), stateOf);
    if (model === undefined) {
      statusBar.hide();
      return;
    }
    statusBar.text = model.text;
    statusBar.tooltip = model.tooltip;
    statusBar.command = { command: 'gitflow.showActions', title: 'Gitflow actions', arguments: [{ repoRoot: model.repoRoot }] };
    statusBar.show();
  };
  const render = (): void => {
    statusView.refresh();
    actionsView.refresh();
    worktreesView.refresh();
    renderStatusBar();
  };
  context.subscriptions.push(
    statusView,
    actionsView,
    statusBar,
    vscode.window.registerTreeDataProvider('gitflow.status', statusView),
    vscode.window.registerTreeDataProvider('gitflow.actions', actionsView),
    worktreesView,
    vscode.window.registerTreeDataProvider('gitflow.worktrees', worktreesView),
    vscode.window.onDidChangeActiveTextEditor(renderStatusBar),
  );

  // Refresh on git state changes (debounced by the store).
  let watcher: GitWatcher | undefined;
  const watcherReady = gitApi().then((git) => {
    watcher = new GitWatcher({
      git,
      repositories: () => registry.list().map((repository) => ({ root: repository.root, status: store.get(repository.root)?.status })),
      watch: (target, onChange) => {
        const fileWatcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(target.base), target.glob));
        fileWatcher.onDidChange(onChange);
        fileWatcher.onDidCreate(onChange);
        fileWatcher.onDidDelete(onChange);
        return fileWatcher;
      },
      onChange: (root) => store.refresh(root),
    });
    if (git === undefined) {
      output.appendLine('The built-in Git extension is not available: watching the git directories instead.');
    }
    context.subscriptions.push(watcher);
  });

  context.subscriptions.push(
    store.onDidChange(() => {
      watcher?.update();
      render();
    }),
    registry.onDidChange(() => {
      void vscode.commands.executeCommand('setContext', 'gitflow.hasWorktrees', registry.groups().length > 0);
      watchWorktrees();
      const roots = new Set(registry.list().map((repository) => repository.root));
      for (const root of store.roots()) {
        if (!roots.has(root)) {
          store.delete(root);
        }
      }
      watcher?.update();
      render();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => void rescan()),
    vscode.workspace.onDidSaveTextDocument((document) => {
      const owner = registry.ownerOf(document.uri.fsPath);
      if (owner !== undefined) {
        store.refresh(owner.root);
      }
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('gitflow')) {
        settings = currentSettings();
        client = createClient();
        setup.reset();
        void rescan();
      }
    }),
  );

  // The MCP server for the editor's AI assistant (VS Code 1.101+ or Cursor), run with
  // the CLI and the repositories the extension uses.
  const mcpChanged = new vscode.EventEmitter<void>();
  const mcp = registerMcpServer({ vscode: mcpApi(vscode), cursor: cursorMcpApi(vscode) }, {
    extensionPath: context.extensionPath,
    version: String((context.extension.packageJSON as { version?: unknown }).version),
    execPath: process.execPath,
    cli: () => settings.cliPath ?? bundledCliPath,
    bash: () => settings.bashPath,
    roots: () => registry.list().map((repository) => repository.root),
    onDidChange: (listener) => mcpChanged.event(listener),
    log: (line) => output.appendLine(line),
  });
  context.subscriptions.push(
    mcpChanged,
    ...(mcp === undefined ? [] : [mcp]),
    registry.onDidChange(() => mcpChanged.fire()),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('gitflow.cliPath') || event.affectsConfiguration('gitflow.bashPath')) {
        mcpChanged.fire();
      }
    }),
  );

  // Commands.
  const commandContext: CommandContext = {
    gitflow,
    registry,
    store,
    lock: new RepositoryLock(),
    prompter,
    notifier,
    opener: vscodeOpener,
    progress: vscodeProgress,
    output,
    setup,
    pullRequests: new Map(),
    workspace,
    openAfterCreate: () => settings.worktreeOpenAfterCreate,
    refreshWorktrees: () => void rescan(),
  };
  const commands: Record<string, (target?: unknown) => unknown> = {
    'gitflow.status.refresh': async (target) => {
      const repository = registry.find(targetRoot(target) ?? '');
      await (repository === undefined ? rescan() : store.refreshNow(repository.root));
    },
    'gitflow.start.work': startWork(commandContext),
    'gitflow.start.release': startRelease(commandContext),
    'gitflow.start.hotfix': startHotfix(commandContext),
    'gitflow.finish': finish(commandContext),
    'gitflow.sync': sync(commandContext),
    'gitflow.tag': tag(commandContext),
    'gitflow.openPullRequest': openPullRequest(commandContext),
    'gitflow.worktree.add': addWorktree(commandContext),
    'gitflow.worktree.open': openWorktree(commandContext),
    'gitflow.worktree.addToWorkspace': addWorktreeToWorkspace(commandContext),
    'gitflow.worktree.reveal': revealWorktree(commandContext),
    'gitflow.worktree.remove': removeWorktree(commandContext),
    'gitflow.worktrees.refresh': () => rescan(),
    'gitflow.showOutput': () => output.show(),
    'gitflow.showActions': showActions(commandContext, (command, ...args) => Promise.resolve(vscode.commands.executeCommand(command, ...args))),
  };
  for (const [id, handler] of Object.entries(commands)) {
    context.subscriptions.push(vscode.commands.registerCommand(id, handler));
  }

  render();
  void rescan();

  return {
    ready: async () => {
      await watcherReady;
      let current: Promise<unknown>;
      do {
        current = scanning;
        await current;
      } while (current !== scanning);
    },
    repositories: () => registry.list(),
    statusTree: () => statusTree(registry.list(), stateOf, cli),
    actionsTree: () => actionsTree(registry.list(), stateOf),
    mcpServerDefinitions: () => (mcp?.provider === undefined ? undefined : Promise.resolve(mcp.provider.provideMcpServerDefinitions(undefined))),
    overridePorts: (ports) => {
      prompterOverride = ports.prompter;
      notifierOverride = ports.notifier;
    },
  };

  function currentSettings(): Settings {
    const configuration = vscode.workspace.getConfiguration('gitflow');
    return readSettings((key) => configuration.get(key));
  }

  function createClient(): GitflowClient {
    const options = clientOptions(settings, {
      minCliVersion,
      bundledCliPath,
      env: process.env,
      onCommand: (event) => formatCommandEvent(event).forEach((line) => output.appendLine(line)),
    });
    const created = new GitflowClient(options);
    cli = undefined;
    // Which CLI runs, for the Status view; resolution errors are reported
    // by the commands that need the CLI.
    created.resolve().then(
      (resolved) => {
        if (client === created) {
          cli = { source: cliSource(resolved.cli, options), path: resolved.cli };
          output.appendLine(`Using gitflow ${resolved.version} (${cli.source}): ${resolved.cli}`);
          statusView.refresh();
        }
      },
      () => undefined,
    );
    return created;
  }
}

export function deactivate(): void {
  // Everything is released through context.subscriptions.
}

function activeFilePath(): string | undefined {
  const uri = vscode.window.activeTextEditor?.document.uri;
  return uri?.scheme === 'file' ? editorPath(uri.fsPath) : undefined;
}

function readMinCliVersion(packageJson: unknown): string | undefined {
  const value = (packageJson as { gitflowToolkit?: { minCliVersion?: unknown } } | undefined)?.gitflowToolkit?.minCliVersion;
  return typeof value === 'string' ? value : undefined;
}

interface GitExtensionExports {
  enabled?: boolean;
  getAPI(version: 1): GitApiLike;
}

/** The built-in Git extension's API, or undefined when it is disabled or missing. */
async function gitApi(): Promise<GitApiLike | undefined> {
  try {
    const extension = vscode.extensions.getExtension<GitExtensionExports>('vscode.git');
    if (extension === undefined) {
      return undefined;
    }
    const exports = extension.isActive ? extension.exports : await extension.activate();
    return exports.enabled === false ? undefined : exports.getAPI(1);
  } catch {
    return undefined;
  }
}
