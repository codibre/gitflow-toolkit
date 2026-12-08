// Copies the gitflow CLI of this checkout into cli/ so the extension package
// ships it (the same entries `make install` copies). Runs before every
// `vsce package` / `vsce publish` through the vscode:prepublish script.
//   node scripts/copy-cli.mjs [--root <repository root>] [--out <directory>]
import { chmodSync, cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ENTRIES = ['bin', 'lib', 'adapters', 'VERSION', 'LICENSE'];

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({
  options: {
    root: { type: 'string', default: path.resolve(packageRoot, '../..') },
    out: { type: 'string', default: path.join(packageRoot, 'cli') },
  },
});
const root = path.resolve(values.root);
const out = path.resolve(values.out);

function fail(message) {
  console.error(`copy-cli: ${message}`);
  process.exit(1);
}

function filesUnder(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

const missing = ENTRIES.filter((entry) => !existsSync(path.join(root, entry)));
if (missing.length > 0) {
  fail(`${root} is not a gitflow-toolkit checkout: missing ${missing.join(', ')}`);
}

// bash cannot run scripts with CRLF line endings (a Windows checkout without
// the repository's .gitattributes): refuse instead of shipping a broken CLI.
const sources = ENTRIES.flatMap((entry) => {
  const source = path.join(root, entry);
  return statSync(source).isDirectory() ? filesUnder(source) : [source];
});
const crlf = sources.filter((file) => readFileSync(file).includes('\r\n'));
if (crlf.length > 0) {
  fail(`CRLF line endings in ${crlf.map((file) => path.relative(root, file).split(path.sep).join('/')).join(', ')}; check out with LF endings (see .gitattributes)`);
}

rmSync(out, { recursive: true, force: true });
for (const entry of ENTRIES) {
  cpSync(path.join(root, entry), path.join(out, entry), { recursive: true });
}

// The command and the adapters are run directly; keep them executable even
// when the checkout lost the mode (e.g. packaging on Windows).
const executables = [path.join(out, 'bin/gitflow'), ...filesUnder(path.join(out, 'adapters')).filter((file) => !file.endsWith('.js'))];
for (const file of executables) {
  chmodSync(file, statSync(file).mode | 0o755);
}

console.log(`copy-cli: ${readFileSync(path.join(out, 'VERSION'), 'utf8').trim()} from ${root} -> ${path.relative(process.cwd(), out) || '.'}`);
