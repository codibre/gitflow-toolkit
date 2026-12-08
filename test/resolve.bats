#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  create_scenario
}

# Runs a resolve_* function in a fresh shell; GF_TAG_PREFIX comes from the env.
resolve() {
  run --separate-stderr "${GITFLOW_TEST_BASH:-bash}" -c \
    'set -euo pipefail
     for lib in core semver git adapter resolve; do . "$GITFLOW_ROOT/lib/$lib.sh"; done
     "$@"' _ "$@"
}

# Commits the version file on main and develop and pushes both.
commit_version() {
  local adapter="$1" version="$2"
  case "$adapter" in
    node) printf '{\n  "name": "app",\n  "version": "%s"\n}\n' "$version" >package.json ;;
    python) printf '[project]\nname = "app"\nversion = "%s"\n' "$version" >pyproject.toml ;;
    text) printf '%s\n' "$version" >VERSION ;;
  esac
  git add -A
  git commit --quiet -m "chore: set version $version"
  git push --quiet origin main
  git branch --quiet -f develop main
  git push --quiet -f origin develop
}

push_branches() {
  local branch
  for branch in "$@"; do
    git push --quiet origin "main:refs/heads/${branch}"
  done
  git fetch --quiet --prune origin
}

add_tags() {
  local tag
  for tag in "$@"; do
    git tag "$tag"
  done
}

@test "resolve_current uses the version file alone when there are no tags or branches" {
  commit_version text 1.2.3

  resolve resolve_current origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.3" ]
  [ -z "$stderr" ]
}

@test "resolve_current reads the version file on the base ref, not the working tree" {
  commit_version text 1.2.3
  git switch --quiet develop
  printf '1.4.0\n' >VERSION
  git commit --quiet -am "chore: bump"
  git push --quiet origin develop
  git switch --quiet main

  resolve resolve_current origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "1.4.0" ]
  [ -z "$stderr" ]
}

@test "resolve_current takes a higher tag and warns naming both values" {
  commit_version text 1.2.3
  add_tags v1.0.0 v1.5.0

  resolve resolve_current origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "1.5.0" ]
  [ "$stderr" = "gitflow: warning: version file VERSION on origin/develop is 1.2.3, behind 1.5.0 from tag v1.5.0" ]
}

@test "resolve_current takes a higher remote release branch" {
  commit_version text 1.2.3
  push_branches release/1.3.0

  resolve resolve_current origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "1.3.0" ]
  [ "$stderr" = "gitflow: warning: version file VERSION on origin/develop is 1.2.3, behind 1.3.0 from remote branch release/1.3.0" ]
}

@test "resolve_current takes a higher remote hotfix branch" {
  commit_version text 1.2.3
  add_tags v1.2.3
  push_branches hotfix/1.2.4

  resolve resolve_current origin/main

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.4" ]
  [ "$stderr" = "gitflow: warning: version file VERSION on origin/main is 1.2.3, behind 1.2.4 from remote branch hotfix/1.2.4" ]
}

@test "resolve_current does not warn when the version file is the highest" {
  commit_version text 2.0.0
  add_tags v1.9.0
  push_branches release/1.10.0

  resolve resolve_current origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "2.0.0" ]
  [ -z "$stderr" ]
}

@test "resolve_current compares versions numerically" {
  commit_version text 1.2.0
  add_tags v1.9.0 v1.10.0 v1.2.0

  resolve resolve_current origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "1.10.0" ]
  [ "$stderr" = "gitflow: warning: version file VERSION on origin/develop is 1.2.0, behind 1.10.0 from tag v1.10.0" ]
}

@test "resolve_current ignores non-semver tags and branches silently" {
  commit_version text 1.2.3
  add_tags vnext v2.0 v03.0.0 v4.0.0-rc.1 latest
  push_branches release/next hotfix/urgent release/v5.0.0 feat/9.9.9

  resolve resolve_current origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.3" ]
  [ -z "$stderr" ]
}

@test "resolve_current ignores package tags such as vscode-vX.Y.Z and mcp-vX.Y.Z" {
  commit_version text 1.2.3
  add_tags vscode-v9.9.9 mcp-v9.9.9

  resolve resolve_current origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.3" ]
  [ -z "$stderr" ]
}

@test "resolve_current ignores package tags with an empty tag prefix" {
  commit_version text 1.2.3
  add_tags vscode-v9.9.9 mcp-v9.9.9

  GF_TAG_PREFIX='' resolve resolve_current origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.3" ]
  [ -z "$stderr" ]
}

@test "resolve_current honours a custom tag prefix" {
  commit_version text 1.2.3
  add_tags v9.0.0 rel-2.0.0

  GF_TAG_PREFIX=rel- resolve resolve_current origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "2.0.0" ]
  [ "$stderr" = "gitflow: warning: version file VERSION on origin/develop is 1.2.3, behind 2.0.0 from tag rel-2.0.0" ]
}

@test "resolve_current honours an empty tag prefix" {
  commit_version text 1.2.3
  add_tags v9.0.0 3.0.0

  GF_TAG_PREFIX='' resolve resolve_current origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "3.0.0" ]
  [ "$stderr" = "gitflow: warning: version file VERSION on origin/develop is 1.2.3, behind 3.0.0 from tag 3.0.0" ]
}

@test "resolve_current reads a node version file" {
  commit_version node 0.4.1
  add_tags v0.4.0

  resolve resolve_current origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "0.4.1" ]
  [ -z "$stderr" ]
}

@test "resolve_current reads a python version file" {
  commit_version python 3.1.4

  resolve resolve_current origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "3.1.4" ]
  [ -z "$stderr" ]
}

@test "resolve_current fails when the version file is not plain semver" {
  commit_version text v1.2.3

  resolve resolve_current origin/develop

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [[ "$stderr" == "gitflow: error: "* ]]
}

@test "resolve_current leaves no temporary files behind" {
  commit_version text 1.2.3
  mkdir "${BATS_TEST_TMPDIR}/tmp"

  TMPDIR="${BATS_TEST_TMPDIR}/tmp" resolve resolve_current origin/develop

  [ "$status" -eq 0 ]
  [ -z "$(ls -A "${BATS_TEST_TMPDIR}/tmp")" ]
}

@test "resolve_next minor bumps the minor of the current version" {
  commit_version text 1.2.3
  add_tags v1.2.3

  resolve resolve_next minor origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "1.3.0" ]
  [ -z "$stderr" ]
}

@test "resolve_next major bumps the major of the current version" {
  commit_version node 1.2.3

  resolve resolve_next major origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "2.0.0" ]
  [ -z "$stderr" ]
}

@test "resolve_next bumps from the highest source and keeps the warning" {
  commit_version text 1.2.3
  push_branches release/1.3.0

  resolve resolve_next minor origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "1.4.0" ]
  [ "$stderr" = "gitflow: warning: version file VERSION on origin/develop is 1.2.3, behind 1.3.0 from remote branch release/1.3.0" ]
}

@test "resolve_next accepts an explicit version greater than the current one" {
  commit_version text 1.2.3

  resolve resolve_next minor origin/develop 1.2.10

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.10" ]
  [ -z "$stderr" ]
}

@test "resolve_next rejects an explicit version that is not greater" {
  commit_version text 1.2.3

  resolve resolve_next minor origin/develop 1.2.3

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: version 1.2.3 must be greater than the current version 1.2.3" ]
}

@test "resolve_next rejects an invalid explicit version" {
  commit_version text 1.2.3

  resolve resolve_next major origin/develop v2.0.0

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: invalid version 'v2.0.0' (expected X.Y.Z)" ]
}

# Same as resolve, but resolve_current is replaced to report a fixed version:
# real refs always lift the current version above any existing tag or
# hotfix branch, so the collision guards are only reachable this way.
resolve_with_current() {
  local current="$1"
  shift
  run --separate-stderr "${GITFLOW_TEST_BASH:-bash}" -c \
    'set -euo pipefail
     for lib in core semver git adapter resolve; do . "$GITFLOW_ROOT/lib/$lib.sh"; done
     stub_version="$1"; shift
     resolve_current() { printf "%s\n" "$stub_version"; }
     "$@"' _ "$current" "$@"
}

@test "resolve_next fails when the computed minor already exists as a tag" {
  commit_version text 1.2.3
  add_tags v1.3.0

  resolve_with_current 1.2.3 resolve_next minor origin/develop

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: tag v1.3.0 already exists" ]
}

@test "resolve_next fails when the explicit version already exists as a tag with a custom prefix" {
  commit_version text 1.2.3
  add_tags rel-1.5.0

  GF_TAG_PREFIX=rel- resolve_with_current 1.2.3 resolve_next major origin/develop 1.5.0

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: tag rel-1.5.0 already exists" ]
}

@test "resolve_next patch takes the next free number after an open hotfix branch" {
  commit_version text 1.0.24
  add_tags v1.0.24
  push_branches hotfix/1.0.25

  resolve resolve_next patch origin/main

  [ "$status" -eq 0 ]
  [ "$output" = "1.0.26" ]
}

@test "resolve_next patch skips taken hotfix branches and tags" {
  commit_version text 1.0.24
  add_tags v1.0.25 v1.0.27
  push_branches hotfix/1.0.26

  resolve_with_current 1.0.24 resolve_next patch origin/main

  [ "$status" -eq 0 ]
  [ "$output" = "1.0.28" ]
  [ -z "$stderr" ]
}

@test "resolve_next patch checks tags with the configured prefix" {
  commit_version text 1.0.24
  add_tags v1.0.25 rel-1.0.26

  GF_TAG_PREFIX=rel- resolve_with_current 1.0.24 resolve_next patch origin/main

  [ "$status" -eq 0 ]
  [ "$output" = "1.0.25" ]
}

@test "resolve_next patch does not accept an explicit version" {
  commit_version text 1.0.24

  resolve resolve_next patch origin/main 1.0.30

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: an explicit version is not accepted for patch" ]
}

@test "resolve_next rejects an unknown kind" {
  commit_version text 1.0.24

  resolve resolve_next prerelease origin/main

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: unknown version kind 'prerelease' (expected major, minor or patch)" ]
}

@test "resolve_next patch ignores open release branches" {
  commit_version text 1.0.24
  add_tags v1.0.24
  push_branches release/1.1.0

  resolve resolve_next patch origin/main

  [ "$status" -eq 0 ]
  [ "$output" = "1.0.25" ]
  [ -z "$stderr" ]
}

@test "resolve_next minor still counts open hotfix branches" {
  commit_version text 1.0.24
  push_branches hotfix/1.0.25

  resolve resolve_next minor origin/develop

  [ "$status" -eq 0 ]
  [ "$output" = "1.1.0" ]
}
