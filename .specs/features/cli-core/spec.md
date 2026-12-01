# CLI Core Specification

## Problem Statement

Teams following git-flow rely on memory and manual steps: picking the base branch, naming the branch, bumping the version file, choosing the next version number, and opening the release and back-merge pull requests. Each manual step drifts across people and repositories, and concurrent hotfixes can claim the same version. This feature delivers the CLI that automates those steps for any repository whose version lives in `package.json`, `pyproject.toml` or a plain `VERSION` file.

## Goals

- [x] Every branch created by `gitflow start` uses the correct base and a name that passes the naming rules.
- [x] `start release` and `start hotfix` produce exactly one bump commit with the computed version, and the same version can never be claimed twice.
- [x] `finish`, `sync` and `tag` cover the end of a release/hotfix without ever merging anything.
- [x] The core runs with only `git` and `bash`; a version adapter only needs the runtime of its own ecosystem.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Merging pull requests | Merges stay with humans and host rules (see merge policy in `docs/design.md`). |
| Creating `develop` or initial tags in existing repos | Each project adopts the flow at its own pace. |
| Pre-release / build metadata versions (`1.0.0-beta`, `+build`) | Not needed for v1; rejected with a clear error. |
| Dynamic versions (`setuptools-scm`, `dynamic = ["version"]`) | The version must be a literal in the file. |
| Package-manager distribution | Git only in v1. |

---

## User Stories

### P1: Start a work branch ⭐ MVP

**User Story**: As a developer, I want `gitflow start <type> <name>` to create my branch from the right base with the standard name, so that I never have to remember the convention.

**Why P1**: It is the most frequent operation and the base of the naming standard.

**Acceptance Criteria**:

1. WHEN I run `gitflow start feat <name>` THEN the system SHALL fetch the remote, create `feat/<name>` from the remote-tracking `develop` and check it out.
2. WHEN `<type>` is `bugfix`, `chore` or `docs` THEN the system SHALL behave as in (1) with that prefix.
3. WHEN `<type>` is not one of `feat`, `bugfix`, `chore`, `docs`, `release`, `hotfix` THEN the system SHALL exit non-zero and list the accepted types.
4. WHEN `<name>` does not match `^[a-z0-9][a-z0-9._-]*$` THEN the system SHALL exit non-zero, explain the rule and create nothing.
5. WHEN the branch already exists locally or on the remote THEN the system SHALL exit non-zero and create nothing.
6. WHEN the working tree has uncommitted changes THEN the system SHALL exit non-zero and create nothing.
7. WHEN the configured develop branch does not exist on the remote THEN the system SHALL exit non-zero naming the missing branch.

**Independent Test**: In a temporary repo with `main` and `develop`, run `gitflow start feat login-form` and check that `feat/login-form` is checked out and its parent is `origin/develop`.

---

### P1: Version adapters ⭐ MVP

**User Story**: As a maintainer of a Node.js, Python or manifest-less project, I want the toolkit to read and write my project version in its native file, so that bumps need no manual edit.

**Why P1**: Release and hotfix depend on reading and writing the version.

**Acceptance Criteria**:

1. WHEN the repo has `package.json` THEN the `node` adapter SHALL read its `version` and write a new one, also updating `package-lock.json` (root `version` and `packages[""].version`) when that file exists.
2. WHEN the repo has `pyproject.toml` with `[project].version` or `[tool.poetry].version` THEN the `python` adapter SHALL read and write that value, changing only that line.
3. WHEN no adapter is configured THEN the system SHALL auto-detect it from the files present at the version root.
4. WHEN more than one of `package.json`, `pyproject.toml` and `VERSION` exists and no adapter is configured THEN the system SHALL exit non-zero asking to set `version_adapter`.
5. WHEN the version is not a plain `X.Y.Z` THEN the system SHALL exit non-zero showing the value found.
6. WHEN writing a version THEN the adapter SHALL keep the rest of the file byte-for-byte (formatting, key order, comments, final newline).
7. WHEN the adapter's runtime (`node` or `python3`) is not available THEN the system SHALL exit non-zero naming the missing runtime.
8. WHEN the repo has a `VERSION` file (or `version_adapter=text`) THEN the `text` adapter SHALL read and write a file whose only content is `X.Y.Z`, preserving the presence or absence of the final newline.

**Independent Test**: Run the adapter's `get` and `set 1.2.3` on fixture files and diff them against expected output.

---

### P1: Start a release ⭐ MVP

**User Story**: As a release manager, I want `gitflow start release` to cut a release branch with the next minor version already bumped, so that stabilization starts from a consistent state.

**Why P1**: Releases are the core of git-flow and the main source of manual version errors.

**Acceptance Criteria**:

1. WHEN I run `gitflow start release` THEN the system SHALL compute the next minor version (`X.(Y+1).0`), create `release/<version>` from the remote-tracking `develop`, commit the bump as `chore(release): bump version to <version>` and push the branch.
2. WHEN I pass `--major` THEN the next version SHALL be `(X+1).0.0`.
3. WHEN I pass `--version X.Y.Z` THEN the system SHALL use it if it is greater than the current version, and exit non-zero otherwise.
4. WHEN another `release/*` branch exists on the remote THEN the system SHALL exit non-zero naming it.
5. WHEN the computed version already exists as a tag THEN the system SHALL exit non-zero.
6. WHEN the push fails THEN the system SHALL keep the local branch, report the failure and exit non-zero.

**Independent Test**: In a repo at `1.4.2`, run `gitflow start release` and check that `release/1.5.0` exists on the remote with exactly one commit over `develop` that changes only the version file(s).

---

### P1: Start a hotfix ⭐ MVP

**User Story**: As a developer on call, I want `gitflow start hotfix` to cut a hotfix branch from `main` with the next patch version bumped, so that urgent fixes never collide on version numbers.

**Why P1**: Hotfixes are urgent and concurrent; collisions are the failure we must prevent.

**Acceptance Criteria**:

1. WHEN I run `gitflow start hotfix` THEN the system SHALL compute the next patch version, create `hotfix/<version>` from the remote-tracking main branch, commit `chore(release): bump version to <version>` and push the branch.
2. WHEN a `hotfix/<version>` for the computed version already exists on the remote THEN the system SHALL take the next free patch number.
3. WHEN the push is rejected because the branch was created meanwhile THEN the system SHALL exit non-zero and tell the user to run the command again.
4. WHEN the computed version already exists as a tag THEN the system SHALL skip to the next free patch number.

**Independent Test**: With `hotfix/1.0.25` already on the remote and `main` at `1.0.24`, run `gitflow start hotfix` and check that `hotfix/1.0.26` is created.

---

### P1: Version resolution ⭐ MVP

**User Story**: As a maintainer, I want the next version computed from every source of truth, so that the version file, tags and open branches can never disagree silently.

**Why P1**: Shared by release and hotfix; it is what makes collisions impossible.

**Acceptance Criteria**:

1. WHEN computing the next version THEN the system SHALL take as current the highest of: the version file on the base branch, tags matching `<tag_prefix>X.Y.Z`, remote `hotfix/X.Y.Z` branches and, for release versions only, remote `release/X.Y.Z` branches (a hotfix patches the released version, so an open release must not move it to the next minor).
2. WHEN the version file is lower than another source THEN the system SHALL print a warning naming both values.
3. WHEN no tag or branch exists THEN the system SHALL use the version file alone.
4. WHEN comparing versions THEN the system SHALL compare numerically (`1.10.0` > `1.9.0`).

**Independent Test**: Unit-test the resolver with combinations of file version, tags and branch names.

---

### P1: Finish a release or hotfix ⭐ MVP

**User Story**: As a release manager, I want `gitflow finish` to open the pull request that ships my release or hotfix, so that the right target and title are always used.

**Why P1**: Without it the flow ends in manual, inconsistent steps.

**Acceptance Criteria**:

1. WHEN I run `gitflow finish` on `release/<v>` or `hotfix/<v>` THEN the system SHALL push the branch and open a pull request to the main branch titled `chore(release): <v>`.
2. WHEN `gh` is not installed or not authenticated THEN the system SHALL push the branch and print the compare URL (for GitHub remotes) or the source/target branch names (other hosts), and exit zero.
3. WHEN a pull request for that branch is already open THEN the system SHALL print its URL and exit zero.
4. WHEN run on any other branch THEN the system SHALL exit non-zero explaining that `finish` applies to release and hotfix branches.
5. WHEN the system opens the pull request THEN it SHALL print a reminder that it must be merged with a merge commit.
6. The system SHALL never merge a pull request.

**Independent Test**: With `gh` stubbed on `PATH`, run `gitflow finish` on `release/1.5.0` and assert the stub was called with base `main`, head `release/1.5.0` and the expected title.

---

### P1: Tag the released version ⭐ MVP

**User Story**: As a CI pipeline, I want `gitflow tag` to tag the main branch with the version in its version file, so that every release has a tag on the commit that shipped.

**Why P1**: Tags are a source for version resolution and the anchor of a release.

**Acceptance Criteria**:

1. WHEN I run `gitflow tag` with the main branch checked out THEN the system SHALL create an annotated tag `<tag_prefix><version>` on `HEAD` and push it.
2. WHEN the tag already exists on `HEAD` THEN the system SHALL exit zero without changes.
3. WHEN the tag exists on a different commit THEN the system SHALL exit non-zero.
4. WHEN `HEAD` is not the main branch THEN the system SHALL exit non-zero.

**Independent Test**: In a repo whose `main` has version `1.5.0`, run `gitflow tag` twice; the first creates and pushes `v1.5.0`, the second is a no-op.

---

### P1: Configuration ⭐ MVP

**User Story**: As a maintainer, I want to override branch names, tag prefix and version location in one file, so that the toolkit fits repos that use `master` or keep the version in a subfolder.

**Why P1**: Repositories still using `master` cannot use the tool without it.

**Acceptance Criteria**:

1. WHEN `.gitflow-toolkit` exists at the repo root THEN the system SHALL read `main_branch`, `develop_branch`, `remote`, `tag_prefix`, `version_adapter` and `version_file` from it.
2. WHEN a key is missing THEN the system SHALL use the defaults `main`, `develop`, `origin`, `v`, `auto` and the repo root.
3. WHEN the file contains an unknown key or a malformed line THEN the system SHALL exit non-zero naming the line.
4. The system SHALL read the file as `key=value` data and SHALL never execute it.

**Independent Test**: With a config setting `main_branch=master`, run `gitflow start hotfix` and check the base is `origin/master`.

---

### P2: Back-merge with `sync`

**User Story**: As a release manager, I want `gitflow sync` to open the pull request that brings `main` back into `develop`, so that `develop` always contains every released change.

**Why P2**: Back-merges can be opened by hand; automating them is the next most valuable step after shipping.

**Acceptance Criteria**:

1. WHEN I run `gitflow sync` and `main` has commits not in `develop` THEN the system SHALL open a pull request from `main` to `develop` titled `chore(release): back-merge <main_branch> into <develop_branch>`.
2. WHEN a `release/*` branch is open THEN the pull request SHALL target that release branch instead of `develop`.
3. WHEN `main` has no commits missing from the target THEN the system SHALL print that nothing needs syncing and exit zero.
4. WHEN `gh` is unavailable THEN the system SHALL behave as in Finish (2).
5. WHEN the system opens the pull request THEN it SHALL print a reminder that it must be merged with a merge commit.

**Independent Test**: With `main` one commit ahead of `develop` and `gh` stubbed, run `gitflow sync` and assert base `develop`, head `main`.

---

### P2: Help and discoverability

**User Story**: As a new user, I want `gitflow --help`, `gitflow <command> --help` and `gitflow --version`, so that I can use the tool without reading the source.

**Acceptance Criteria**:

1. WHEN I run `gitflow --help` or no arguments THEN the system SHALL list commands and exit zero (help) or non-zero (no arguments).
2. WHEN I run `gitflow <command> --help` THEN the system SHALL describe that command and its options.
3. WHEN I run `gitflow --version` THEN the system SHALL print the toolkit version.

**Independent Test**: Snapshot the help output.

---

### P2: Merge-policy documentation

**User Story**: As a maintainer adopting the toolkit, I want documentation of the recommended merge methods and GitHub rulesets, so that my host enforces the flow the toolkit assumes.

**Acceptance Criteria**:

1. WHEN I read the docs THEN they SHALL explain why release/hotfix merges and back-merges must use merge commits and short-lived branches use rebase.
2. The docs SHALL include a ruleset example for the main and develop branches using `allowed_merge_methods`.

**Independent Test**: Review the doc against this repository's own rulesets.

---

### P3: `finish` for work branches

**User Story**: As a developer, I want `gitflow finish` on `feat/*`, `bugfix/*`, `chore/*` and `docs/*` to open a pull request to `develop`.

**Acceptance Criteria**:

1. WHEN run on a work branch THEN the system SHALL push it and open a pull request to `develop`.

---

## Edge Cases

- WHEN the command runs outside a git repository THEN the system SHALL exit non-zero with a clear message.
- WHEN no remote named `origin` exists THEN the system SHALL exit non-zero (remote name configurable as `remote`, default `origin`).
- WHEN `git fetch` fails (offline) THEN `start` SHALL exit non-zero instead of branching from stale refs.
- WHEN the repository is in detached HEAD or mid-rebase/merge THEN the system SHALL refuse to start or finish.
- WHEN the version file has Windows line endings THEN the adapter SHALL preserve them.
- WHEN `pyproject.toml` has both `[project].version` and `[tool.poetry].version` THEN the python adapter SHALL update both if they are equal and exit non-zero if they differ.
- WHEN the version file is not at the root (`version_file` set) THEN the adapter SHALL use that path relative to the repo root.

---

## Requirement Traceability

| Requirement ID | Story | Status | Tests (`test/`) |
| --- | --- | --- | --- |
| START-01..07 | P1: Start a work branch | Verified | `start-work.bats`, `git.bats` |
| ADAPT-01..08 | P1: Version adapters | Verified | `adapter-node.bats`, `adapter-python.bats`, `adapter-text.bats`, `adapter.bats` |
| REL-01..06 | P1: Start a release | Verified | `start-release.bats`, `resolve.bats` |
| HOT-01..04 | P1: Start a hotfix | Verified | `start-hotfix.bats`, `resolve.bats` |
| VER-01..04 | P1: Version resolution | Verified | `resolve.bats`, `semver.bats` |
| FIN-01..06 | P1: Finish a release or hotfix | Verified | `finish.bats`, `pr.bats` |
| TAG-01..04 | P1: Tag the released version | Verified | `tag.bats` |
| CONF-01..04 | P1: Configuration | Verified | `config.bats` |
| SYNC-01..05 | P2: Back-merge with sync | Verified | `sync.bats`, `pr.bats` |
| HELP-01..03 | P2: Help and discoverability | Verified | `help.bats`, `cli.bats` |
| DOCS-01..02 | P2: Merge-policy documentation | Verified | review of `docs/merge-policy.md` |
| WFIN-01 | P3: finish for work branches | Verified | `finish.bats` |

IDs map to the acceptance criteria numbers of each story (e.g. `REL-03` = Start a release, criterion 3). Edge cases are covered in `git.bats`, `config.bats`, the adapter suites and `e2e.bats` (full cycle per adapter).

**Coverage:** 54 requirements, 54 verified by tests (298 bats tests on Linux and macOS bash 3.2, shellcheck clean).

---

## Success Criteria

- [x] All P1 acceptance criteria covered by `bats` tests running on Linux and macOS in CI.
- [x] `shellcheck` passes with no warnings.
- [x] A full cycle (start feat → start release → finish → tag → start hotfix → finish → tag → sync) runs end to end in a test repository using only `git`, `bash` and the adapter runtime.
