# gitflow-toolkit

**Vision:** A small, language-agnostic CLI that makes the git-flow branching model the path of least resistance: right base, right name, right version, every time.
**For:** Teams that use git-flow (long-lived `main` and `develop`, short-lived feature/release/hotfix branches) in repositories of any language.
**Solves:** Branch names drift, versions are bumped by hand (or forgotten), hotfixes collide on the same version number, and release/back-merge pull requests are opened inconsistently.

## Goals

- Starting any branch takes one command and always produces the standard name and base: 100% of branches created by the tool pass the naming rules.
- Release and hotfix branches always start with exactly one bump commit; two concurrent hotfixes can never claim the same version.
- Adoption requires nothing beyond `git` and `bash` (plus the runtime the project already has for its version adapter).

## Tech Stack

**Core:**

- Language: Bash 3.2+ (the macOS default), on Linux and macOS
- Runtime dependencies: `git` (2.30+)
- Version adapters: `node` (Node.js projects), `python3` 3.11+ (`tomllib`), `text` (plain `VERSION` file, no runtime)

**Key dependencies (dev only):** `bats-core` (tests), `shellcheck` (lint)

**Optional integration:** GitHub CLI (`gh`) for opening pull requests.

## Scope

**v1 includes:**

- `start` for `feat`, `bugfix`, `chore`, `docs`, `release`, `hotfix`
- Version adapters for Node.js (`package.json`), Python (`pyproject.toml`) and plain text (`VERSION`)
- `finish`, `sync` (pull requests only, never merges) and `tag`
- Per-repository configuration file
- Documentation of the recommended merge policy and rulesets

**Explicitly out of scope:**

- Merging pull requests
- Build, test, CI/CD or deployment of consumer projects
- Bootstrapping existing repositories (creating `develop` or initial tags)
- Package-manager distribution (npm, pip): git only in v1
- Pre-release versions (`1.0.0-beta`, `rc`) and dynamic versioning (`setuptools-scm`)

## Constraints

- Technical: no dependency beyond `git` + `bash` for the core; must not assume any git host, CI, ticketing system or naming scheme for `<name>`.
- Resources: maintained by a small volunteer team; keep the codebase small and fully tested.
- Public project: documentation in English, MIT licensed.
