// Downloads VS Code (cached in .vscode-test/) and runs the extension host
// suite against a multi-root workspace of two folders, with the fake CLI
// configured through gitflow.cliPath. Linux CI runs it under xvfb-run.
import { runTests } from '@vscode/test-electron';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

async function main(): Promise<void> {
  const packageRoot = path.resolve(__dirname, '../../..');
  const work = mkdtempSync(path.join(tmpdir(), 'gitflow-vscode-host-'));
  const folders = ['repo-a', 'repo b'].map((name) => path.join(work, name));
  folders.forEach((folder) => mkdirSync(folder));
  const workspaceFile = path.join(work, 'fixture.code-workspace');
  writeFileSync(
    workspaceFile,
    JSON.stringify({
      folders: folders.map((folder) => ({ path: folder })),
      settings: { 'gitflow.cliPath': path.join(packageRoot, 'test/fixtures/fake-gitflow') },
    }),
  );

  await runTests({
    extensionDevelopmentPath: packageRoot,
    extensionTestsPath: path.join(__dirname, 'index.js'),
    cachePath: path.join(packageRoot, '.vscode-test'),
    ...(process.env.VSCODE_TEST_VERSION ? { version: process.env.VSCODE_TEST_VERSION } : {}),
    launchArgs: [
      workspaceFile,
      '--disable-extensions',
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes',
      `--user-data-dir=${path.join(work, 'user-data')}`,
    ],
    extensionTestsEnv: {
      FAKE_GITFLOW_LOG: path.join(work, 'cli.log'),
      GITFLOW_TEST_FOLDERS: JSON.stringify(folders),
    },
  });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
