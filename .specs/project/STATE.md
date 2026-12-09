# State

**Last Updated:** 2026-12-09
**Current Work:** worktree-support specified (AD-018), slices A/B/C planned in `features/worktree-support/tasks.md`. Previously: ide-integration implemented (D1–D5): D5 (`feat/mcp-server`) adds the MCP server (`packages/mcp`, `@codibre/gitflow-toolkit-mcp`, `mcp-v*` publish workflow) and its registration from the extension (VS Code 1.101+). First publishes of the extension and the MCP server wait for CLI 0.4.0 on `main`, the `codibre` Marketplace publisher, Open VSX namespace and npm organization, and the `VSCE_PAT`/`OVSX_PAT`/`NPM_TOKEN` secrets. Still to verify: Cursor (extension MCP registration and `.cursor/mcp.json`), the first workflow dry runs from the default branch. github-release implemented (`chore/github-release`, last of the stack): `release.yml` publishes the GitHub Release of each `vX.Y.Z` tag (`scripts/github-release.sh`), and a manual run backfills the missing ones; after merge, a maintainer runs it once by hand to create `v0.2.0`/`v0.3.0` and move "Latest" off `v0.1.0`.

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

### AD-009: develop accepts merge commits for back-merges (2026-11-30)

**Decision:** The `develop` ruleset allows `merge` and `rebase`; work branches are rebased by convention, back-merges from `main` use a merge commit.
**Reason:** Rulesets choose merge methods by target branch only, so a rebase-only `develop` cannot take the merge-commit back-merge opened by `gitflow sync`.
**Trade-off:** Nothing stops a merge commit on a feature PR; the PR body and the `finish` reminder say "Merge with rebase".
**Impact:** `docs/merge-policy.md` recommends this setup and documents the bypass alternative.

### AD-010: Module autoload and dispatch by command name (2026-11-30)

**Decision:** `bin/gitflow` sources every `lib/*.sh` and `lib/commands/*.sh` and dispatches `gitflow <cmd>` to `cmd_<cmd>` when `lib/commands/<cmd>.sh` exists and `<cmd>` matches `^[a-z]+$`; help is answered before dispatch.
**Reason:** Parallel command tasks were all editing the same dispatcher lines.
**Trade-off:** Every module must define functions only (no top-level side effects).
**Impact:** A new command is a single new file.

### AD-011: CI on macOS is informative, not required (2026-11-30)

**Decision:** Only `check (ubuntu-latest)` is a required status check; `check (macos-latest)` (bash 3.2) still runs on every PR. Jobs time out after 10 minutes (3 minutes was too short for the macOS run once the suite grew).
**Reason:** macOS runners sat in the queue and were cancelled without starting, blocking merges.
**Trade-off:** A bash 3.2 regression can be merged; confirm the macOS job is green before every release.
**Impact:** Release checklist must include a green macOS run on the release branch.

### AD-012: Specs keep requirements and decisions, not execution plans (2026-12-01)

**Decision:** `.specs/` keeps PROJECT, ROADMAP, STATE, TESTING and each feature's spec and design; task breakdowns are removed once a feature ships.
**Reason:** Requirements, decisions and test traceability stay useful to contributors; execution plans only matter while the work runs, and git history keeps them.
**Trade-off:** Per-task history lives in pull requests, not in the tree.
**Impact:** Spec traceability points to test files instead of tasks.

### AD-013: CLI JSON contract (2026-12-07)

**Decision:** `start`, `finish`, `sync`, `tag` and `status` accept `--json` and then print exactly one JSON envelope (`schemaVersion`, `command`, `ok`, `exitCode`, `result`, `warnings`, `error`) on stdout; stdout is redirected to stderr for the run and the document goes out on fd 3 from the top-level `EXIT` trap. Within `schemaVersion` 1 fields may only be added. `result` is always an object (partial on failure).
**Reason:** Integrations (IDE extension, MCP server) must not scrape human text nor re-implement the flow; temp files survive the `$(...)` subshells where `die`/`warn` run.
**Trade-off:** JSON mode needs `mktemp` and `rm` besides git and bash; encoding is pure bash (no `jq`).
**Impact:** `lib/json.sh`, hooks in `die`/`usage_error`/`warn`/`adapter_run`, result fields in each command, new `gitflow status`.

### AD-014: npm workspaces for the TypeScript packages (2026-12-08)

**Decision:** The editor integrations live under `packages/*` as npm workspaces (root `package.json` is `private`, dev tooling only: TypeScript 6.0, typescript-eslint, vitest). `.gitflow-toolkit` pins the toolkit's own `version_adapter=text`; `.gitignore` covers `node_modules/` and build outputs; `.gitattributes` keeps LF endings in every file bash reads (Git for Windows checkouts).
**Reason:** One repository keeps the CLI and its wrappers on the same JSON contract; npm ships with Node, so contributors need no extra tool. Without the pin, auto-detection would find both `package.json` and `VERSION` and the toolkit's own release would fail.
**Trade-off:** Contributors to the packages need Node.js 22.12+ (vitest 5); TypeScript stays on 6.0 until typescript-eslint supports 7.
**Impact:** `make install` and `install.sh` are unchanged (they copy only `bin lib adapters VERSION LICENSE`); CI gains a `packages` job (Windows informative).

### AD-015: Independent versioning of the CLI and the packages (2026-12-08)

**Decision:** The CLI keeps `VERSION` and `vX.Y.Z` tags from its own flow; each package keeps its own `package.json` version, bumped in its own pull request, and is tagged `<package>-vX.Y.Z` on `main` by a maintainer. Each package declares `gitflowToolkit.minCliVersion`, enforced at runtime by the client.
**Reason:** An extension fix must not force a CLI release and vice versa.
**Trade-off:** A release that carries only package changes still bumps the CLI minor; package tags are pushed by hand (tags pushed with `GITHUB_TOKEN` do not start workflows).
**Impact:** The resolver and `install.sh` ignore package tags (regression tests); `develop` reports the previous CLI version, so development builds and tests override `minCliVersion`.

### AD-016: The extension bundles the CLI of its own commit (2026-12-08)

**Decision:** `vsce package` copies `bin lib adapters VERSION LICENSE` of the checkout into the `.vsix` (`packages/vscode/cli/`); the extension runs it unless `gitflow.cliPath` is set, and falls back to `gitflow` on `PATH` only when there is no bundled copy. Activation restores the executable bits of the command and the adapters. The publish workflow (`vscode-v*` tags on `main`) refuses a bundled CLI older than `minCliVersion`.
**Reason:** Users install one thing from the Marketplace or Open VSX and get a CLI that matches the extension; behavior does not depend on what is on the machine.
**Trade-off:** A CLI fix reaches extension users only with a new extension release; a newer CLI on `PATH` is ignored unless configured.
**Impact:** `copy-cli.mjs`, `check-vsix.mjs`, `bundledCli.ts`, `publish-vscode.yml` with `scripts/verify-package-release.sh vscode`; secrets `VSCE_PAT`/`OVSX_PAT` in the `marketplaces` environment.

### AD-017: The MCP server is an npm package with the CLI of its commit (2026-12-08)

**Decision:** `@codibre/gitflow-toolkit-mcp` is published to npm (`mcp-vX.Y.Z` tags on `main`, `npm publish --provenance`) as one esbuild bundle (`dist/bin.cjs`, no runtime dependencies) plus a copy of the CLI of the same commit (`cli/`), and exposes only the `gitflow-toolkit-mcp` bin. The server runs `--cli`, else `GITFLOW_CLI`, else the bundled CLI, else `gitflow` on `PATH`, and only inside its `--root` folders. The VS Code extension registers the same bundle (`dist/mcp.js`) through `vscode.lm.registerMcpServerDefinitionProvider` when the editor has it (VS Code 1.101+), run by the editor's own executable with `ELECTRON_RUN_AS_NODE=1`; `engines.vscode` stays `^1.85.0`.
**Reason:** `npx -y @codibre/gitflow-toolkit-mcp` works with only git and bash, behaves like the extension (AD-016), and lets the publish workflow refuse a CLI older than `minCliVersion`; feature detection keeps older VS Code versions and other editors supported.
**Trade-off:** The design first planned a package without the CLI; now a CLI fix reaches MCP users only with a new package release. The npm package carries the CLI files but installs no `gitflow` command, so AD-003 still holds for the CLI. Cursor's support for the registration API is unverified.
**Impact:** `packages/mcp`, `publish-mcp.yml` (Environment `npm`, secret `NPM_TOKEN`), `scripts/verify-package-release.sh` shared by both publish workflows, `packages/vscode/src/mcp.ts` and `contributes.mcpServerDefinitionProviders`.

### AD-018: Worktree support scope (2026-12-09)

**Decision:** `gitflow worktree` is a native optional command (Milestone 4, slices A/B/C). It supports the container layout (bare common dir, `.bare` name not required) and the clone layout (default root: sibling `<clone>.worktrees`), and runs from the container directory, reading `.gitflow-toolkit` from the `<remote>/<develop>` blob. `--json` is the only machine-readable output (no tab-separated porcelain). `status --json` gains an additive `layout` field. The extension classifies each folder as repository, worktree or container; in worktree layouts every start creates a worktree, in plain repositories `start` is unchanged.
**Reason:** The extension cannot recognize a container without CLI support from a non-work-tree directory; one JSON contract serves the extension, MCP and scripts; non-users of worktrees must see no change.
**Trade-off:** Config read from the container directory ignores a remote/develop override inside the blob itself; the extension never offers an in-place start in worktree layouts.
**Impact:** `lib/worktree.sh`, `lib/commands/worktree.sh`, `config_parse` split, `status` layout, client worktree methods, extension layout probe and Worktrees view. See `features/worktree-support/`.

---

## Active Blockers

None.

---

## Lessons Learned

### L-001: macOS temp paths are symlinks

**Context:** A config test compared an error path built from `$BATS_TEST_TMPDIR` with the path git printed.
**Problem:** On macOS `/var` is a symlink to `/private/var`; git reports the physical path, so the test failed only on macOS (#20).
**Solution:** Compare against `git rev-parse --show-toplevel`.
**Prevents:** Platform-only test failures on path assertions.

### L-002: Stacked PRs survive rebase merges

**Context:** Branches stacked on an unmerged PR were merged with GitHub's rebase merge after their base.
**Problem:** Rebase merge rewrites SHAs, so the stacked branch carries a duplicate of the base commit.
**Solution:** GitHub skipped the already-applied patch when rebasing the stacked PR (#14–#16 over #13); retarget the PR to `develop` after the base merges.
**Prevents:** Unnecessary waits between dependent PRs.

### L-003: errexit is ignored inside functions called from a condition

**Context:** `gitflow status` computes each field through a wrapper that tolerates failures.
**Problem:** Calling the resolver from `if f; then` or `f || ...` disables `set -e` for everything `f` runs, even inside a subshell that sets `-e` again; `resolve_next` then went on after a failed `current="$(...)"` and reported a bogus "invalid version ''".
**Solution:** Run the function in a `( set -e; ... )` subshell called as a plain command and read its status from a variable (`status_run` sets `STATUS_RC` and always returns 0).
**Prevents:** Silent continuation after errors when reusing command functions as predicates.

---

## Deferred Ideas

- [ ] Infer the release increment from conventional commits — Captured during: refinement
- [ ] npm/pipx distribution — Captured during: refinement
- [ ] Pre-release versions (`-beta`, `-rc`) — Captured during: cli-core specify
- [ ] Ignore `release/*` branches already contained in the main branch instead of requiring merged branches to be deleted — Captured during: e2e cycle
- [ ] Resolve the version-file conflict automatically when back-merging a hotfix into an open release — Captured during: e2e cycle
- [ ] Add a `py_compile` step to `make check` for the python adapter — Captured during: python adapter

---

## Todos

- [x] Confirm the macOS (bash 3.2) job is green on `develop` before cutting `release/0.1.0`.
- [ ] Release `0.1.0` with `gitflow start release` on this repository (dogfooding through the `text` adapter; `VERSION` starts at `0.0.0` so the default minor bump yields `0.1.0`).

---

## Preferences

**Model Guidance Shown:** never
