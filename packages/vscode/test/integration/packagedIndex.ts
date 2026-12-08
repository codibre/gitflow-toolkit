// Entry point of the installed-package suite (see runPackaged.ts).
import './packaged.test';
import { runAll } from './harness';

export function run(): Promise<void> {
  return runAll();
}
