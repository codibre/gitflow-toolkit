import type { StatusResult } from '@codibre/gitflow-toolkit-client';

/** A complete status of a repository on `feat/login`; override fields as needed. */
export function status(fields: Partial<StatusResult> = {}): StatusResult {
  return {
    cliVersion: '0.4.0',
    repoRoot: '/work/app',
    gitDir: '/work/app/.git',
    gitCommonDir: '/work/app/.git',
    branch: 'feat/login',
    branchType: 'feat',
    operation: null,
    clean: true,
    config: { mainBranch: 'main', developBranch: 'develop', remote: 'origin', tagPrefix: 'v' },
    version: { current: '1.4.2', file: 'package.json', adapter: 'node' },
    openRelease: null,
    openHotfixes: [],
    next: { release: '1.5.0', majorRelease: '2.0.0', hotfix: '1.4.3' },
    remote: { name: 'origin', url: 'git@github.com:o/app.git', webUrl: 'https://github.com/o/app' },
    gh: { installed: true, authenticated: true },
    actions: {
      startWork: { available: true, reason: null },
      startRelease: { available: false, reason: "run 'gitflow start release' from develop" },
      startHotfix: { available: true, reason: null },
      finish: { available: true, reason: null },
      sync: { available: false, reason: 'nothing to sync' },
      tag: { available: false, reason: 'tag runs on main' },
    },
    ...fields,
  };
}
