# gitflow-toolkit

A small, language-agnostic CLI that enforces a [git-flow](https://nvie.com/posts/a-successful-git-branching-model/) workflow:
consistent branch names, automatic version bumps on release and hotfix branches, and tagging on the main branch.

> **Status:** design phase. No code has been released yet. See [docs/design.md](docs/design.md).

## Goals

- **Only `git` and `bash` required.** Optional integrations (such as the GitHub CLI) are used when available.
- **Language-agnostic.** Versions are read and written through adapters. Initial adapters: Node.js (`package.json`) and Python (`pyproject.toml`).
- **Convention over configuration.** Market-standard defaults, overridable per repository through a single config file.
- **Opinionated only about the flow**, not about your build, CI or deployment.

## Planned commands

```sh
gitflow start feat <name>      # feat/<name> from develop
gitflow start bugfix <name>    # bugfix/<name> from develop
gitflow start chore <name>     # chore/<name> from develop
gitflow start docs <name>      # docs/<name> from develop
gitflow start release          # release/X.Y.0 from develop, minor bump commit
gitflow start hotfix           # hotfix/X.Y.Z from main, patch bump commit
gitflow finish                 # opens the pull requests for the current release/hotfix
gitflow sync                   # back-merge main into develop
gitflow tag                    # tags main with the current version (meant for CI)
```

## Installation

Distributed through git only: add it as a submodule or clone it at a tag. Detailed instructions will be added with the first release.

## License

[MIT](LICENSE)
