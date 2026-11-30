# Roadmap

## Milestone 1 — v1.0.0: core CLI

| Feature | Spec | Status |
| --- | --- | --- |
| CLI core (start, version adapters, finish, sync, tag, help, config) | [features/cli-core/spec.md](../features/cli-core/spec.md) | Done — pending release `0.1.0` |

## Milestone 2 — adoption helpers (candidates)

- Reusable CI workflows wrapping `gitflow tag` and `gitflow sync`.
- `gitflow setup-rulesets`: applies the recommended GitHub rulesets via `gh api`.
- Branch-name check usable as a CI step or `pre-push` hook.

## Later (not committed)

- Package-manager distribution (npm, pipx).
- More version adapters (e.g. Cargo, Maven/Gradle).
- Pre-release versions.
