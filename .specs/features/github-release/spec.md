# GitHub Release Specification

**Status:** Planned. Ships last in the IDE integration stack, as branch `chore/github-release` on top of `feat/mcp-server`.

## Problem Statement

The `release` workflow tags every release merged into `main` (`gitflow tag`) and opens the back-merge pull request (`gitflow sync`), but it does not publish a GitHub Release. The only GitHub Release, `v0.1.0`, was created by hand, so the repository page still shows `v0.1.0` as "Latest" while the code is at `v0.3.0`. Users who look at the Releases page or the "Latest" badge see a stale version, and `v0.2.0` and `v0.3.0` have no release notes.

## Goals

- [ ] Every `vX.Y.Z` tag created by the `release` workflow gets a GitHub Release in the same run, marked as latest.
- [ ] The tags already released without a GitHub Release (`v0.2.0`, `v0.3.0`) get one, without hand-written steps outside the workflow.
- [ ] Re-running the workflow is still safe: nothing is duplicated and nothing fails because the release already exists.

## Out of Scope

| Feature | Reason |
| --- | --- |
| A `gitflow` command or flag that creates host releases | The CLI stays host-agnostic; GitHub Releases are a property of this repository's CI. A reusable workflow for consumers is a Milestone 2 candidate. |
| Releases for package tags (`vscode-v*`, `mcp-v*`) | Their publish workflows (IDE integration, D4 and D5) own those artifacts. |
| Hand-written or conventional-commit changelogs | GitHub's generated notes (merged pull requests since the previous tag) are enough for now. |
| Uploading build assets | The CLI ships as source; `install.sh` clones a tag. |

---

## User Stories

### P1: Publish a GitHub Release when a release is tagged ⭐ MVP

**User Story**: As a user of the toolkit, I want each released version to appear on the repository's Releases page with notes, so that I can see the current version and what changed.

**Acceptance Criteria**:

1. WHEN the `release` workflow tags `vX.Y.Z` on `main` THEN it SHALL create the GitHub Release `vX.Y.Z` for that existing tag (`gh release create --verify-tag`), titled `vX.Y.Z`, with generated notes.
2. WHEN the release is created THEN it SHALL be marked as latest only if `vX.Y.Z` is the highest `vX.Y.Z` tag (`--latest` is decided by version, not by creation time).
3. WHEN the GitHub Release for the tag already exists THEN the step SHALL succeed without changing it.
4. WHEN tagging is skipped because the tag already existed (re-run) THEN the release step SHALL still run, so a run that failed after tagging can be completed by re-running it.
5. The release step SHALL run in the same job as `gitflow tag`, after it and before `gitflow sync`, because a tag pushed with `GITHUB_TOKEN` does not trigger other workflows.
6. The workflow SHALL request no permission beyond the current `contents: write` and `pull-requests: write`.

### P2: Backfill releases for tags without one

**User Story**: As a maintainer, I want to create the missing GitHub Releases for past tags from the workflow, so that the Releases page is complete without manual `gh` commands.

**Acceptance Criteria**:

1. WHEN the workflow is started by hand (`workflow_dispatch`) THEN it SHALL create a GitHub Release for every `vX.Y.Z` tag that has none, oldest first, with notes generated against the previous `vX.Y.Z` tag.
2. WHEN backfilling THEN only the highest version SHALL be marked as latest.
3. WHEN every tag already has a release THEN the backfill SHALL change nothing and succeed.
4. Package tags (`vscode-v*`, `mcp-v*`) SHALL be ignored.

**Note:** After this branch is merged and the next release goes out, running the workflow once by hand backfills `v0.2.0` and `v0.3.0` and moves "Latest" off `v0.1.0`.

---

## Edge Cases

- Tag pushed but the release step failed (network, API): re-running the job completes it (P1-4).
- A hotfix `vX.Y.(Z+1)` tagged while a higher minor already exists (not possible today, since hotfix branches from `main`): the latest flag still follows the highest version.
- `gh` missing or not authenticated in the runner: the job already fails at `gh auth status`; keep it that way.

## Requirement Traceability

| Requirement ID | Story | Status | Verification |
| --- | --- | --- | --- |
| GHREL-01..06 | P1: Publish a GitHub Release when a release is tagged | Pending | Workflow script tested with bats against a `gh` stub; first real release |
| GHREL-07..10 | P2: Backfill releases for tags without one | Pending | Same bats tests; manual `workflow_dispatch` run |

## Implementation Notes

- Keep the logic in a small script under `.github/scripts/` (shellchecked, bats-tested with the existing `test/helpers/gh-stub`), not inline YAML, so it can be tested locally.
- The script lists tags with `git tag -l 'v[0-9]*.[0-9]*.[0-9]*'`, sorts them by version, and checks for an existing release with `gh release view <tag>`.

## Success Criteria

- [ ] The Releases page lists `v0.1.0`, `v0.2.0`, `v0.3.0` and the next release, with the highest one marked "Latest".
- [ ] Re-running the `release` workflow on an already-released version is a no-op that succeeds.
