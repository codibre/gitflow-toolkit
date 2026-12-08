// Entry point loaded by @vscode/test-electron inside the extension host.
import './extension.test';
import './mcp.test';
import { runAll } from './harness';

export function run(): Promise<void> {
  return runAll();
}
