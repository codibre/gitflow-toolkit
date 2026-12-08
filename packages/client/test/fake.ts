import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { locateBash } from '../src/bash.js';

export const FAKE_CLI = fileURLToPath(new URL('./fixtures/fake-gitflow', import.meta.url));
// Git for Windows bash on Windows (never the WSL launcher), bash on PATH elsewhere.
export const BASH = locateBash({});

export function tempDir(prefix = 'gitflow-client-'): string {
  return mkdtempSync(path.join(tmpdir(), prefix));
}

/** What the fake CLI recorded: cwd, GIT_TERMINAL_PROMPT and argv. */
export function readLog(file: string): { cwd: string; prompt: string; args: string[] }[] {
  const runs: { cwd: string; prompt: string; args: string[] }[] = [];
  let run: { cwd: string; prompt: string; args: string[] } = { cwd: '', prompt: '', args: [] };
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (line.startsWith('cwd=')) {
      run = { cwd: line.slice(4), prompt: '', args: [] };
      runs.push(run);
    } else if (line.startsWith('GIT_TERMINAL_PROMPT=')) {
      run.prompt = line.slice('GIT_TERMINAL_PROMPT='.length);
    } else if (line.startsWith('arg=')) {
      run.args.push(line.slice(4));
    }
  }
  return runs;
}

export function envelope(fields: Record<string, unknown>): string {
  return JSON.stringify({
    schemaVersion: 1,
    command: 'status',
    ok: true,
    exitCode: 0,
    result: {},
    warnings: [],
    error: null,
    ...fields,
  });
}
