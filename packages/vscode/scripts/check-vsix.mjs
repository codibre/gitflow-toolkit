// Checks a packaged .vsix: the bundled CLI and the bundle are inside, nothing
// outside the allowlist is, and the bundled CLI runs and reports the VERSION
// of this checkout.
//   node scripts/check-vsix.mjs [<file.vsix>] [--min-cli]
//   --min-cli  also require the bundled CLI to be at least
//              gitflowToolkit.minCliVersion (the publish workflow sets it)
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import yauzl from 'yauzl';

const REQUIRED = [
  'extension/package.json',
  'extension/dist/extension.js',
  'extension/dist/mcp.js',
  'extension/cli/bin/gitflow',
  'extension/cli/VERSION',
  'extension/cli/LICENSE',
  'extension/cli/lib/core.sh',
  'extension/cli/adapters/text',
  'extension/LICENSE.txt',
  'extension/readme.md',
  'extension/changelog.md',
  'extension/media/icon.png',
];
const FORBIDDEN = [/(^|\/)node_modules\//, /^extension\/(src|test|out|scripts|\.vscode-test)\//, /\.tsx?$/, /\.map$/, /\.vsix$/];

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(packageRoot, '../..');
const manifest = JSON.parse(readFileSync(path.join(packageRoot, 'package.json'), 'utf8'));
const { values, positionals } = parseArgs({ options: { 'min-cli': { type: 'boolean', default: false } }, allowPositionals: true });
const vsix = path.resolve(positionals[0] ?? path.join(packageRoot, `${manifest.name}-${manifest.version}.vsix`));

const problems = [];

function readZip(file) {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true }, (error, zip) => {
      if (error) {
        reject(error);
        return;
      }
      const entries = [];
      zip.on('error', reject);
      zip.on('end', () => resolve(entries));
      zip.on('entry', (entry) => {
        if (entry.fileName.endsWith('/')) {
          zip.readEntry();
          return;
        }
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError) {
            reject(streamError);
            return;
          }
          const chunks = [];
          stream.on('data', (chunk) => chunks.push(chunk));
          stream.on('error', reject);
          stream.on('end', () => {
            // Unix mode, when the archive recorded one (made on Unix).
            const mode = entry.versionMadeBy >> 8 === 3 ? (entry.externalFileAttributes >>> 16) & 0o777 : undefined;
            entries.push({ name: entry.fileName, data: Buffer.concat(chunks), mode });
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}

function compareVersions(a, b) {
  const [x, y] = [a, b].map((version) => version.split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

const entries = await readZip(vsix);
const names = new Set(entries.map((entry) => entry.name));

for (const name of REQUIRED.filter((required) => !names.has(required))) {
  problems.push(`missing ${name}`);
}
for (const name of [...names].filter((entry) => FORBIDDEN.some((pattern) => pattern.test(entry)))) {
  problems.push(`unexpected ${name}`);
}

// Run the bundled CLI from a temporary copy of extension/cli.
const work = mkdtempSync(path.join(tmpdir(), 'gitflow-check-vsix-'));
let cliVersion = '';
try {
  for (const entry of entries.filter(({ name }) => name.startsWith('extension/cli/'))) {
    const target = path.join(work, entry.name.slice('extension/'.length));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, entry.data, { mode: entry.mode ?? 0o644 });
  }
  const gitflow = path.join(work, 'cli/bin/gitflow');
  cliVersion = execFileSync('bash', [gitflow, '--version'], { encoding: 'utf8' }).trim();
  const checkout = readFileSync(path.join(repoRoot, 'VERSION'), 'utf8').trim();
  if (cliVersion !== checkout) {
    problems.push(`bundled CLI reports ${cliVersion}, the checkout's VERSION is ${checkout}`);
  }
  const gitflowEntry = entries.find(({ name }) => name === 'extension/cli/bin/gitflow');
  if (process.platform !== 'win32' && gitflowEntry?.mode !== undefined && (statSync(gitflow).mode & 0o111) === 0) {
    problems.push('extension/cli/bin/gitflow is not executable in the package');
  }
} catch (error) {
  problems.push(`bundled CLI does not run: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}

const minCliVersion = manifest.gitflowToolkit?.minCliVersion;
if (values['min-cli'] && cliVersion !== '' && compareVersions(cliVersion, minCliVersion) < 0) {
  problems.push(`bundled CLI ${cliVersion} is older than gitflowToolkit.minCliVersion ${minCliVersion}`);
}

if (problems.length > 0) {
  console.error(`check-vsix: ${path.basename(vsix)}:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`);
  process.exit(1);
}
const size = statSync(vsix).size;
console.log(`check-vsix: ${path.basename(vsix)} ok: ${names.size} files, ${(size / 1024).toFixed(1)} KiB, bundled CLI ${cliVersion} (minCliVersion ${minCliVersion})`);
