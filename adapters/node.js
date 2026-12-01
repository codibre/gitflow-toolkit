'use strict';

// Reads and writes the version of a package.json (and its package-lock.json)
// by splicing only the target string token, so every other byte is kept.

const fs = require('fs');
const path = require('path');

const PLAIN_SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const USAGE = 'usage: node get <package.json> | node set <package.json> <X.Y.Z>';

class AdapterError extends Error {
  constructor(message, exitCode) {
    super(message);
    this.exitCode = exitCode;
  }
}

function fail(message) {
  throw new AdapterError(message, 1);
}

function readJson(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') fail(`file not found: ${file}`);
    fail(`cannot read ${file}: ${err.message}`);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    fail(`invalid JSON in ${file}`);
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    fail(`expected a JSON object in ${file}`);
  }
  return { text, data };
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function display(value) {
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function plainVersion(file, data) {
  if (!hasOwn(data, 'version')) fail(`no top-level "version" in ${file}`);
  const version = data.version;
  if (typeof version !== 'string' || !PLAIN_SEMVER.test(version)) {
    fail(`version in ${file} is not a plain X.Y.Z: ${display(version)}`);
  }
  return version;
}

function samePath(a, b) {
  return a.length === b.length && a.every((key, idx) => key === b[idx]);
}

// Returns the [start, end) range of the string token at keyPath (including
// its quotes), or null. Input must already be valid JSON. Like JSON.parse,
// the last duplicate key wins.
function findStringRange(text, keyPath) {
  let i = 0;
  let found = null;

  const skipWhitespace = () => {
    while (i < text.length && ' \t\n\r'.includes(text[i])) i++;
  };

  const scanString = () => {
    const start = i;
    i++;
    while (text[i] !== '"') {
      if (text[i] === '\\') i++;
      i++;
    }
    i++;
    return [start, i];
  };

  const scanValue = (current) => {
    skipWhitespace();
    const ch = text[i];
    if (ch === '{') {
      i++;
      skipWhitespace();
      if (text[i] === '}') {
        i++;
        return;
      }
      for (;;) {
        skipWhitespace();
        const [keyStart, keyEnd] = scanString();
        const key = JSON.parse(text.slice(keyStart, keyEnd));
        skipWhitespace();
        i++; // ':'
        scanValue(current.concat([key]));
        skipWhitespace();
        if (text[i++] === '}') return;
      }
    }
    if (ch === '[') {
      i++;
      skipWhitespace();
      if (text[i] === ']') {
        i++;
        return;
      }
      for (let index = 0; ; index++) {
        scanValue(current.concat([index]));
        skipWhitespace();
        if (text[i++] === ']') return;
      }
    }
    if (ch === '"') {
      const range = scanString();
      if (samePath(current, keyPath)) found = range;
      return;
    }
    while (i < text.length && !',}] \t\n\r'.includes(text[i])) i++;
  };

  scanValue([]);
  return found;
}

function spliceVersions(file, text, keyPaths, version) {
  const ranges = keyPaths.map((keyPath) => {
    const range = findStringRange(text, keyPath);
    if (!range) fail(`cannot locate ${JSON.stringify(keyPath)} string in ${file}`);
    return range;
  });
  ranges.sort((a, b) => b[0] - a[0]);
  let result = text;
  for (const [start, end] of ranges) {
    result = result.slice(0, start) + JSON.stringify(version) + result.slice(end);
  }
  return result;
}

function lockKeyPaths(data) {
  const keyPaths = [];
  if (hasOwn(data, 'version')) keyPaths.push(['version']);
  const packages = data.packages;
  if (packages && typeof packages === 'object' && hasOwn(packages, '')) {
    const root = packages[''];
    if (root && typeof root === 'object' && hasOwn(root, 'version')) {
      keyPaths.push(['packages', '', 'version']);
    }
  }
  return keyPaths;
}

function commandGet(file) {
  const { data } = readJson(file);
  process.stdout.write(`${plainVersion(file, data)}\n`);
}

function commandSet(file, version) {
  if (!PLAIN_SEMVER.test(version)) fail(`invalid version '${version}' (expected X.Y.Z)`);

  const manifest = readJson(file);
  plainVersion(file, manifest.data);
  const writes = [[file, spliceVersions(file, manifest.text, [['version']], version)]];

  const lockFile = path.join(path.dirname(file), 'package-lock.json');
  if (fs.existsSync(lockFile)) {
    const lock = readJson(lockFile);
    const keyPaths = lockKeyPaths(lock.data);
    if (keyPaths.length > 0) {
      writes.push([lockFile, spliceVersions(lockFile, lock.text, keyPaths, version)]);
    }
  }

  for (const [target, content] of writes) fs.writeFileSync(target, content, 'utf8');
  process.stdout.write(writes.map(([target]) => `${target}\n`).join(''));
}

function main(args) {
  const [command, ...rest] = args;
  if (command === 'get' && rest.length === 1) return commandGet(rest[0]);
  if (command === 'set' && rest.length === 2) return commandSet(rest[0], rest[1]);
  throw new AdapterError(USAGE, 2);
}

try {
  main(process.argv.slice(2));
} catch (err) {
  if (!(err instanceof AdapterError)) throw err;
  process.stderr.write(`gitflow: error: ${err.message}\n`);
  process.exitCode = err.exitCode;
}
