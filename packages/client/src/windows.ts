import path from 'node:path';

/** `taskkill.exe` from the Windows system directory, never from PATH. */
export function taskkillPath(env: Record<string, string | undefined>): string {
  const key = Object.keys(env).find((name) => name.toLowerCase() === 'systemroot');
  const systemRoot = (key === undefined ? undefined : env[key]) || 'C:\\Windows';
  return path.win32.join(systemRoot, 'System32', 'taskkill.exe');
}
