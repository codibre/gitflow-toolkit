import { type CommandEvent, CliTimeoutError, GitflowClient } from '@codibre/gitflow-toolkit-client';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatCommandEvent } from '../../src/output';

const at = new Date('2026-12-08T10:00:00.000Z');

function event(fields: Partial<CommandEvent> = {}): CommandEvent {
  return {
    command: 'start',
    args: ['start', 'feat', 'login', '--json'],
    cwd: '/work/my app',
    durationMs: 42,
    exitCode: 0,
    signal: null,
    stderr: "Switched to a new branch 'feat/login'\r\n",
    warnings: [],
    error: undefined,
    ...fields,
  };
}

describe('formatCommandEvent', () => {
  it('logs argv, cwd, exit code, duration and stderr', () => {
    expect(formatCommandEvent(event(), at)).toEqual([
      '[2026-12-08T10:00:00.000Z] gitflow start feat login --json (in /work/my app): exit 0 after 42 ms',
      "  | Switched to a new branch 'feat/login'",
    ]);
  });

  it('quotes arguments with spaces and logs warnings', () => {
    const lines = formatCommandEvent(event({ args: ['start', 'docs', "it's x"], warnings: ['gh is not authenticated'], stderr: '' }), at);

    expect(lines).toEqual([
      `[2026-12-08T10:00:00.000Z] gitflow start docs 'it'\\''s x' (in /work/my app): exit 0 after 42 ms`,
      '  warning: gh is not authenticated',
    ]);
  });

  it('logs why a run did not exit', () => {
    const lines = formatCommandEvent(event({ exitCode: null, stderr: '', error: new CliTimeoutError(30000) }), at);

    expect(lines[0]).toContain('did not exit after 42 ms');
    expect(lines[1]).toBe('  error: gitflow did not finish within 30000 ms and was stopped');
    expect(formatCommandEvent(event({ exitCode: null, signal: 'SIGTERM', stderr: '' }), at)[0]).toContain('killed by SIGTERM');
  });

  it('never logs tokens from the environment', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'gitflow-vscode-'));
    const cli = path.join(dir, 'gitflow');
    writeFileSync(
      cli,
      [
        'if [ "$1" = --version ]; then echo 9.9.9; exit 0; fi',
        'echo "debug: running" >&2',
        `printf '%s' '{"schemaVersion":1,"command":"status","ok":true,"exitCode":0,"result":{},"warnings":[],"error":null}'`,
      ].join('\n'),
    );
    const lines: string[] = [];
    const client = new GitflowClient({
      cliPath: cli,
      env: { ...process.env, GH_TOKEN: 'ghp_secret_one', GITHUB_TOKEN: 'ghs_secret_two' },
      onCommand: (received) => lines.push(...formatCommandEvent(received)),
    });

    await client.status(dir);

    expect(lines.join('\n')).toContain('gitflow status --json');
    expect(lines.join('\n')).not.toMatch(/secret|GH_TOKEN|GITHUB_TOKEN/);
  });
});
