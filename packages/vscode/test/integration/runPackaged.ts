// Installs the packaged .vsix with VS Code's own installer and runs
// packaged.test.ts against the installed copy: no gitflow.cliPath, no
// gitflow on PATH, and the executable bits of the bundled CLI removed, so
// the extension must run its bundled CLI and restore the bits itself.
// Run `npm run package` first. Linux needs a display (xvfb-run -a).
//   node out/test/integration/runPackaged.js [<file.vsix>]
import { downloadAndUnzipVSCode, resolveCliPathFromVSCodeExecutablePath, runTests } from '@vscode/test-electron';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

interface Manifest {
  name: string;
  publisher: string;
  version: string;
  gitflowToolkit: { minCliVersion: string };
}

const posix = process.platform !== 'win32';

async function main(): Promise<void> {
  const packageRoot = path.resolve(__dirname, '../../..');
  const manifest = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8')) as Manifest;
  const vsix = path.resolve(process.argv[2] ?? path.join(packageRoot, `${manifest.name}-${manifest.version}.vsix`));
  if (!existsSync(vsix)) {
    throw new Error(`${vsix} not found: run npm run package first`);
  }
  const work = mkdtempSync(path.join(tmpdir(), 'gitflow-vscode-packaged-'));

  const vscodeExecutablePath = await downloadAndUnzipVSCode({
    cachePath: path.join(packageRoot, '.vscode-test'),
    ...(process.env.VSCODE_TEST_VERSION ? { version: process.env.VSCODE_TEST_VERSION } : {}),
  });
  const extensionsDir = path.join(work, 'extensions');
  const code = resolveCliPathFromVSCodeExecutablePath(vscodeExecutablePath);
  execFileSync(code, [`--extensions-dir=${extensionsDir}`, `--user-data-dir=${path.join(work, 'install-data')}`, '--install-extension', vsix], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  const id = `${manifest.publisher}.${manifest.name}-${manifest.version}`.toLowerCase();
  const installed = readdirSync(extensionsDir)
    .map((entry) => path.join(extensionsDir, entry))
    .find((entry) => path.basename(entry).toLowerCase() === id);
  if (installed === undefined) {
    throw new Error(`the installer left no ${id} in ${extensionsDir}`);
  }

  const executables = [path.join(installed, 'cli/bin/gitflow'), path.join(installed, 'cli/adapters/text')];
  if (posix) {
    const kept = executables.every((file) => (statSync(file).mode & 0o111) !== 0);
    console.log(`VS Code's installer ${kept ? 'kept' : 'dropped'} the executable bit of the bundled CLI`);
    executables.forEach((file) => chmodSync(file, 0o644));
  }

  // develop reports the previous CLI release until the next one is cut
  // (AD-015): stand in for a release checkout so the version check passes.
  const versionFile = path.join(installed, 'cli/VERSION');
  const bundled = readFileSync(versionFile, 'utf8').trim();
  if (compareVersions(bundled, manifest.gitflowToolkit.minCliVersion) < 0) {
    console.log(`bundled CLI ${bundled} < minCliVersion ${manifest.gitflowToolkit.minCliVersion}: the installed copy reports the minimum`);
    writeFileSync(versionFile, `${manifest.gitflowToolkit.minCliVersion}\n`);
  }

  const repo = path.join(work, 'repo');
  mkdirSync(repo);
  const git = (...args: string[]): void => {
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo });
  };
  git('init', '--quiet', '--initial-branch=main');
  writeFileSync(path.join(repo, 'VERSION'), '1.0.0\n');
  git('add', 'VERSION');
  git('commit', '--quiet', '-m', 'chore: initial commit');
  git('branch', 'develop');

  await runTests({
    vscodeExecutablePath,
    extensionDevelopmentPath: installed,
    extensionTestsPath: path.join(__dirname, 'packagedIndex.js'),
    launchArgs: [
      repo,
      '--disable-extensions',
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes',
      `--extensions-dir=${path.join(work, 'no-extensions')}`,
      `--user-data-dir=${path.join(work, 'user-data')}`,
    ],
    extensionTestsEnv: {
      PATH: pathWithoutGitflow(),
      GITFLOW_TEST_EXTENSION_DIR: installed,
      GITFLOW_TEST_REPO: repo,
    },
  });
}

/** PATH minus every directory holding a gitflow command. */
function pathWithoutGitflow(): string {
  return (process.env.PATH ?? '')
    .split(path.delimiter)
    .filter((dir) => dir !== '' && !existsSync(path.join(dir, 'gitflow')))
    .join(path.delimiter);
}

function compareVersions(a: string, b: string): number {
  const [x = [], y = []] = [a, b].map((version) => version.split('.').map(Number));
  return (x[0] ?? 0) - (y[0] ?? 0) || (x[1] ?? 0) - (y[1] ?? 0) || (x[2] ?? 0) - (y[2] ?? 0);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
