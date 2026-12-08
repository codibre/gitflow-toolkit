import type { CommandEvent } from '@codibre/gitflow-toolkit-client';

/**
 * Log lines of one CLI run: argv, working directory, duration, exit code,
 * warnings and stderr. The environment is never logged.
 */
export function formatCommandEvent(event: CommandEvent, now: Date = new Date()): string[] {
  const exit = event.exitCode !== null ? `exit ${event.exitCode}` : event.signal !== null ? `killed by ${event.signal}` : 'did not exit';
  const lines = [`[${now.toISOString()}] gitflow ${event.args.map(quote).join(' ')} (in ${event.cwd}): ${exit} after ${event.durationMs} ms`];
  for (const warning of event.warnings) {
    lines.push(`  warning: ${warning}`);
  }
  if (event.error !== undefined && event.exitCode === null) {
    lines.push(`  error: ${event.error.message}`);
  }
  for (const line of event.stderr.replace(/\r/g, '').split('\n')) {
    if (line !== '') {
      lines.push(`  | ${line}`);
    }
  }
  return lines;
}

function quote(arg: string): string {
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;
}
