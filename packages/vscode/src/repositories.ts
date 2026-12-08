import { Emitter } from './events';
import { baseName, editorPath, findOwner, normalizePath, samePath } from './paths';

export interface Repository {
  /** `repoRoot` reported by `gitflow status`. */
  root: string;
  name: string;
  /** Workspace folders inside this repository. */
  folders: string[];
}

/**
 * Workspace folders mapped to distinct repositories. `probe` returns the
 * repository root of a folder, or undefined when the folder is not in one.
 */
export class RepositoryRegistry {
  private repositories: Repository[] = [];
  private generation = 0;
  private readonly changed = new Emitter<void>();

  readonly onDidChange = this.changed.event;

  constructor(
    private readonly probe: (folder: string) => Promise<string | undefined>,
    private readonly platform: NodeJS.Platform = process.platform,
  ) {}

  /** Probes every folder; only the latest of concurrent updates is kept. */
  async update(folders: readonly string[]): Promise<readonly Repository[]> {
    const generation = ++this.generation;
    const roots = await Promise.all(folders.map((folder) => this.probe(folder).catch(() => undefined)));
    if (generation !== this.generation) {
      return this.repositories;
    }
    const byRoot = new Map<string, Repository>();
    folders.forEach((folder, index) => {
      const root = roots[index];
      if (root === undefined) {
        return;
      }
      const key = normalizePath(root, this.platform);
      const existing = byRoot.get(key);
      if (existing === undefined) {
        byRoot.set(key, { root, name: baseName(root), folders: [folder] });
      } else {
        existing.folders.push(folder);
      }
    });
    this.repositories = [...byRoot.values()];
    this.changed.fire();
    return this.repositories;
  }

  list(): readonly Repository[] {
    return this.repositories;
  }

  find(root: string): Repository | undefined {
    return this.repositories.find((repository) => samePath(repository.root, root, this.platform));
  }

  /** The repository containing `path` (e.g. the active editor's file). */
  ownerOf(path: string): Repository | undefined {
    return findOwner(this.repositories, editorPath(path, this.platform), this.platform);
  }
}
