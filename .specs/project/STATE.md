# State

**Last Updated:** 2026-11-30
**Current Work:** cli-core — phase 4 (T10, T15, T16, T17)

---

## Recent Decisions (Last 60 days)

### AD-001: Merge policy (2026-11-27)

**Decision:** Rebase for short-lived branches into `develop`/`release/*`; merge commit for `release/*`/`hotfix/*` into `main` and for back-merges.
**Reason:** Rebase rewrites SHAs; git-flow needs shared ancestry between `main` and `develop`.
**Trade-off:** `main` and `develop` get merge commits at release points.
**Impact:** `finish` and `sync` print a merge-commit reminder; docs ship recommended rulesets.

### AD-002: Release and hotfix versioning (2026-11-27)

**Decision:** `start release` bumps minor automatically (major/explicit version are opt-in flags); `start hotfix` bumps patch automatically. Branch names carry the version (`hotfix/1.0.24`).
**Reason:** Market-standard git-flow naming; minor is the common release case.
**Trade-off:** No conventional-commit inference of the increment.
**Impact:** Version resolver + semver bump functions.

### AD-003: Distribution through git only (2026-11-27)

**Decision:** v1 is consumed as a submodule or a clone at a tag; no npm/pip packages.
**Reason:** Keep the tool language-agnostic with no packaging overhead.
**Trade-off:** No `npx`/`pipx` install path yet.
**Impact:** Entry point must work from any checkout path.

### AD-004: The toolkit never merges (2026-11-27)

**Decision:** `finish`/`sync` only push and open pull requests.
**Reason:** Merges belong to humans and host rules.
**Trade-off:** One manual step per release.
**Impact:** No merge code paths.

### AD-005: Bash 3.2 compatibility (2026-11-30)

**Decision:** Core scripts target bash 3.2+.
**Reason:** macOS ships bash 3.2; "only git and bash" must hold out of the box.
**Trade-off:** No associative arrays, `mapfile`, `${var,,}`, namerefs; care with empty arrays under `set -u`.
**Impact:** CI runs the suite under macOS `/bin/bash`.

### AD-006: Spec-level behavior choices (2026-11-30)

**Decision:** `start release|hotfix` push immediately; a busy hotfix version skips to the next free patch while a second open release is an error; pre-release versions are rejected; `pyproject.toml` with both `[project]` and `[tool.poetry]` versions updates both only when equal; Python adapter requires 3.11+.
**Reason:** Pushing claims the version; skipping keeps urgent hotfixes unblocked; the rest keeps v1 small and predictable.
**Trade-off:** Repos on pre-release versions cannot use v1.
**Impact:** See spec REL, HOT, ADAPT requirements.

### AD-007: Text adapter in v1 (2026-11-30)

**Decision:** Ship a `text` adapter (plain `VERSION` file) in v1; the toolkit's own version lives in `VERSION`.
**Reason:** Lets the toolkit release itself with its own flow and covers manifest-less projects.
**Trade-off:** One more adapter to maintain (pure bash, small).
**Impact:** ADAPT-08; detection now considers three files.

### AD-008: Hotfix versions ignore open releases (2026-11-30)

**Decision:** The patch (hotfix) resolution ignores remote `release/*` branches; release resolution still counts open hotfixes.
**Reason:** With `release/1.1.0` open and `1.0.24` released, a hotfix must be `1.0.25`, not `1.1.1`.
**Trade-off:** None; VER-01 updated accordingly.
**Impact:** `resolve_current <ref> [kinds...]`; `resolve_next patch` passes `hotfix` only.

---

## Active Blockers

None.

---

## Lessons Learned

None yet.

---

## Deferred Ideas

- [ ] Infer the release increment from conventional commits — Captured during: refinement
- [ ] npm/pipx distribution — Captured during: refinement
- [ ] Pre-release versions (`-beta`, `-rc`) — Captured during: cli-core specify

---

## Todos

None.

---

## Preferences

**Model Guidance Shown:** never
