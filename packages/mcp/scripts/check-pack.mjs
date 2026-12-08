// Checks the npm package made by `npm run package`: the bundled server and
// the bundled CLI are inside, nothing outside the allowlist is, the server
// starts, and the bundled CLI runs and reports the VERSION of this checkout.
//   node scripts/check-pack.mjs [<file.tgz>] [--min-cli]
//   --min-cli  also require the bundled CLI to be at least
//              gitflowToolkit.minCliVersion (the publish workflow sets it)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const REQUIRED = [
  'package.json',
  'README.md',
  'CHANGELOG.md',
  'LICENSE',
  'dist/bin.cjs',
  'cli/bin/gitflow',
  'cli/VERSION',
  'cli/LICENSE',
  'cli/lib/core.sh',
  'cli/adapters/text',
];
const ALLOWED = [/^package\.json$/, /^README\.md$/, /^CHANGELOG\.md$/, /^LICENSE$/, /^dist\/bin\.cjs$/, /^cli\/(bin|lib|adapters)\/.+$/, /^cli\/(VERSION|LICENSE)$/];
const EXECUTABLES = ['dist/bin.cjs', 'cli/bin/gitflow', 'cli/adapters/text'];

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(packageRoot, '../..');
const manifest = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
const { values, positionals } = parseArgs({ options: { 'min-cli': { type: 'boolean', default: false } }, allowPositionals: true });
const tarball = path.resolve(positionals[0] ?? path.join(packageRoot, `${manifest.name.replace('@', '').replace('/', '-')}-${manifest.version}.tgz`));

const problems = [];

function filesUnder(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
}

function compareVersions(a, b) {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

const work = mkdtempSync(path.join(tmpdir(), 'gitflow-check-pack-'));
let cliVersion = '';
let count = 0;
try {
  execFileSync('tar', ['-xzf', tarball, '-C', work]);
  const root = path.join(work, 'package');
  const names = filesUnder(root);
  count = names.length;

  for (const name of REQUIRED.filter((required) => !names.includes(required))) {
    problems.push(`missing ${name}`);
  }
  for (const name of names.filter((entry) => !ALLOWED.some((pattern) => pattern.test(entry)))) {
    problems.push(`unexpected ${name}`);
  }
  if (process.platform !== 'win32') {
    for (const name of EXECUTABLES.filter((entry) => names.includes(entry))) {
      if ((statSync(path.join(root, name)).mode & 0o111) === 0) {
        problems.push(`${name} is not executable in the package`);
      }
    }
  }

  const packed = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  if (packed.bin?.['gitflow-toolkit-mcp'] !== 'dist/bin.cjs') {
    problems.push('bin gitflow-toolkit-mcp is not dist/bin.cjs');
  }
  if (Object.keys(packed.dependencies ?? {}).length > 0) {
    problems.push(`runtime dependencies (the server is bundled): ${Object.keys(packed.dependencies).join(', ')}`);
  }

  const server = execFileSync(process.execPath, [path.join(root, 'dist/bin.cjs'), '--version'], { encoding: 'utf8' }).trim();
  if (server !== manifest.version) {
    problems.push(`dist/bin.cjs reports ${server}, package.json has ${manifest.version}`);
  }
  cliVersion = execFileSync('bash', [path.join(root, 'cli/bin/gitflow'), '--version'], { encoding: 'utf8' }).trim();
  const checkout = readFileSync(path.join(repoRoot, 'VERSION'), 'utf8').trim();
  if (cliVersion !== checkout) {
    problems.push(`bundled CLI reports ${cliVersion}, the checkout's VERSION is ${checkout}`);
  }
} catch (error) {
  problems.push(`cannot check ${path.basename(tarball)}: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}

const minCliVersion = manifest.gitflowToolkit?.minCliVersion;
if (values['min-cli'] && cliVersion !== '' && compareVersions(cliVersion, minCliVersion) < 0) {
  problems.push(`bundled CLI ${cliVersion} is older than gitflowToolkit.minCliVersion ${minCliVersion}`);
}

if (problems.length > 0) {
  console.error(`check-pack: ${path.basename(tarball)}:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
  process.exit(1);
}
const size = statSync(tarball).size;
console.log(`check-pack: ${path.basename(tarball)} ok: ${count} files, ${(size / 1024).toFixed(1)} KiB, bundled CLI ${cliVersion} (minCliVersion ${minCliVersion})`);
