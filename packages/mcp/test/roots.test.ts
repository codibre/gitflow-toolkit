import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { normalizeRoots, RootError, resolveRepository } from '../src/roots.js';

describe('roots', () => {
  let base: string;
  let repo: string;
  let other: string;

  beforeEach(() => {
    base = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'gitflow-mcp-roots-')));
    repo = path.join(base, 'repo');
    other = path.join(base, 'other');
    mkdirSync(path.join(repo, 'packages', 'app'), { recursive: true });
    mkdirSync(path.join(base, 'repo-evil'));
    mkdirSync(other);
  });

  describe('normalizeRoots', () => {
    it('defaults to the working directory', () => {
      expect(normalizeRoots([], repo)).toEqual([repo]);
    });

    it('resolves relative roots against the working directory, follows symlinks and drops duplicates', () => {
      symlinkSync(repo, path.join(base, 'link'));

      expect(normalizeRoots(['repo', path.join(base, 'link'), other], base)).toEqual([repo, other]);
    });

    it('rejects a root that is not a directory', () => {
      expect(() => normalizeRoots([path.join(base, 'missing')], base)).toThrow(RootError);
    });
  });

  describe('resolveRepository', () => {
    it('uses the only root when no repository is given', () => {
      expect(resolveRepository([repo], undefined)).toBe(repo);
    });

    it('accepts a root and a folder inside it, relative paths resolved against the only root', () => {
      expect(resolveRepository([repo], repo)).toBe(repo);
      expect(resolveRepository([repo], path.join(repo, 'packages', 'app'))).toBe(path.join(repo, 'packages', 'app'));
      expect(resolveRepository([repo], 'packages/app')).toBe(path.join(repo, 'packages', 'app'));
    });

    it('accepts a folder whose name starts with two dots', () => {
      mkdirSync(path.join(repo, '..cache'));

      expect(resolveRepository([repo], '..cache')).toBe(path.join(repo, '..cache'));
    });

    it('rejects a path that escapes the root with ..', () => {
      expect(() => resolveRepository([repo], '../other')).toThrow(/outside the allowed roots/);
      expect(() => resolveRepository([repo], path.join(repo, '..', 'other'))).toThrow(RootError);
    });

    it('rejects a sibling whose name starts with the root name', () => {
      expect(() => resolveRepository([repo], path.join(base, 'repo-evil'))).toThrow(/outside the allowed roots/);
    });

    it('rejects a symlink inside the root that points outside it', () => {
      symlinkSync(other, path.join(repo, 'escape'));

      expect(() => resolveRepository([repo], path.join(repo, 'escape'))).toThrow(/outside the allowed roots/);
    });

    it('rejects a path that does not exist', () => {
      expect(() => resolveRepository([repo], path.join(repo, 'missing'))).toThrow(/does not exist/);
    });

    it('asks for a repository, listing the roots, when there are several', () => {
      expect(() => resolveRepository([repo, other], undefined)).toThrow(`several roots: ${repo}, ${other}`);
    });

    it('picks the root that contains an absolute path when there are several, and rejects relative paths', () => {
      expect(resolveRepository([repo, other], other)).toBe(other);
      expect(() => resolveRepository([repo, other], 'packages/app')).toThrow(/absolute path/);
    });

    it('lists the allowed roots in the error', () => {
      const error = (() => {
        try {
          resolveRepository([repo, other], path.join(base, 'repo-evil'));
        } catch (caught) {
          return caught;
        }
        return undefined;
      })();

      expect(error).toBeInstanceOf(RootError);
      expect((error as RootError).roots).toEqual([repo, other]);
    });
  });
});
