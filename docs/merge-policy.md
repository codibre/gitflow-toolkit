# Merge policy

gitflow-toolkit opens pull requests but never merges them. How they are merged matters: git-flow only works when `main` and `develop` share history. This document explains the recommended merge method for each kind of pull request and how to enforce it on GitHub.

## Why

GitHub's "Rebase and merge" always rewrites commits: every commit gets a new SHA on the target branch, even when a fast-forward would have been possible. Squash merges do the same with a single new commit.

That is harmless for short-lived branches, which are deleted after merging. It is harmful for the pull requests that move commits between long-lived branches (`release/*` or `hotfix/*` into `main`, and back-merges from `main`), because git-flow relies on `main` and `develop` sharing ancestry. If those merges rewrite commits:

- **Duplicated commits.** The same change exists twice with different SHAs, once on `develop` and once on `main`.
- **Noisy release pull requests.** The next `release/*` → `main` pull request lists commits that were already released, because git cannot tell they are the same.
- **Repeated conflicts.** Without a common merge base, the same lines conflict again in every release and back-merge.
- **Broken history tools.** `git describe` cannot find the release tag from `develop`, and `git branch --contains <sha>` no longer answers "has this fix shipped?".

A merge commit keeps the original commits and records both parents, so the branches stay related.

## Policy

| Pull request | Merge method |
| --- | --- |
| `feat/*`, `bugfix/*`, `chore/*`, `docs/*` → `develop` or `release/*` | rebase |
| `release/*` → `main`, `hotfix/*` → `main` | merge commit |
| back-merge `main` → `develop` (or the open `release/*`) | merge commit |

Short-lived history stays linear; merge commits appear only at release points. `gitflow finish` and `gitflow sync` print a reminder to merge with a merge commit, and the pull request body says the same.

## Enforcing it on GitHub

### Repository settings

In the repository's general settings, allow both **merge commits** and **rebase merging**. Squash merging can be disabled. Rulesets can only narrow the methods allowed by the repository, never add one.

Also enable **automatically delete head branches**. The toolkit treats every `release/*` branch on the remote as an open release, so a release branch left behind after its merge blocks the next `gitflow start release` and makes `gitflow sync` target it instead of `develop`. Without this setting, delete merged `release/*` and `hotfix/*` branches by hand.

```sh
gh api --method PATCH repos/OWNER/REPO \
  -F allow_merge_commit=true -F allow_rebase_merge=true -F allow_squash_merge=false \
  -F delete_branch_on_merge=true
```

### Rulesets

Branch rulesets can restrict the merge methods per target branch with `allowed_merge_methods` in the `pull_request` rule. The examples below are based on the rulesets used by this repository, without its required status check.

`main` accepts merge commits only:

```json
{
  "name": "main: release merges only",
  "target": "branch",
  "enforcement": "active",
  "conditions": {
    "ref_name": { "include": ["refs/heads/main"], "exclude": [] }
  },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": true,
        "allowed_merge_methods": ["merge"]
      }
    }
  ]
}
```

`develop` accepts rebase and merge commits. Rulesets choose the allowed methods by target branch only, so `develop` must also accept merge commits for the back-merge pull requests opened by `gitflow sync` (`main` → `develop`). Work branches are still rebased by convention: the pull request body and the `gitflow finish` reminder say so.

```json
{
  "name": "develop: rebase (merge commit for back-merges)",
  "target": "branch",
  "enforcement": "active",
  "conditions": {
    "ref_name": { "include": ["refs/heads/develop"], "exclude": [] }
  },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": false,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": true,
        "allowed_merge_methods": ["merge", "rebase"]
      }
    }
  ]
}
```

Optionally, require your CI to pass by adding a rule to `rules` (replace the context with the name of your check job):

```json
{
  "type": "required_status_checks",
  "parameters": {
    "strict_required_status_checks_policy": false,
    "required_status_checks": [{ "context": "YOUR-CHECK-NAME" }]
  }
}
```

Save each ruleset to a file and create it:

```sh
gh api --method POST repos/OWNER/REPO/rulesets --input main-ruleset.json
gh api --method POST repos/OWNER/REPO/rulesets --input develop-ruleset.json
```

Use your configured branch names if they differ from `main` and `develop`.

### Back-merges into `develop`

The example above allows both methods on `develop`. If you prefer `develop` to accept rebase only, add a `bypass_actors` entry for the people who merge back-merges instead, so they can still use a merge commit.

### Back-merging into an open release

When a hotfix ships while a release is open, `gitflow sync` targets that `release/*` branch. Both branches changed the version file (for example `1.5.1` on `main` and `1.6.0` on the release), so the back-merge conflicts on it. Resolve the conflict by keeping the release's version.

### `release/*` and `hotfix/*`

These branches are left unprotected on purpose: stabilization fixes are committed directly on them, and the toolkit pushes the bump commit when it creates them. Protecting them would force a pull request for every fix and block `gitflow start release` / `gitflow start hotfix` from pushing. The trade-off is that nothing stops a force-push to an open release or hotfix branch; they are short-lived and land on `main` through a reviewed pull request.

## Other hosts

The policy itself is host-agnostic. On other git hosts, configure the equivalent per-branch merge method settings, or follow the policy by convention.
