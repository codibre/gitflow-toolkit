#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  create_scenario
}

# Writes the version file for the adapter, commits it on main and makes
# develop point at the same commit on both sides.
commit_version() {
  local adapter="$1" version="$2"
  case "$adapter" in
    node)
      printf '{\n  "name": "app",\n  "version": "%s"\n}\n' "$version" >package.json
      printf '{\n  "name": "app",\n  "version": "%s",\n  "lockfileVersion": 3,\n  "packages": {\n    "": {\n      "name": "app",\n      "version": "%s"\n    }\n  }\n}\n' "$version" "$version" >package-lock.json
      ;;
    python) printf '[project]\nname = "app"\nversion = "%s"\n' "$version" >pyproject.toml ;;
    text) printf '%s\n' "$version" >VERSION ;;
  esac
  publish "chore: set version $version"
}

publish() {
  git add -A
  git commit --quiet -m "$1"
  git push --quiet origin main
  git branch --quiet -f develop main
  git push --quiet -f origin develop
}

remote_git() {
  git --git-dir="$SCENARIO_REMOTE" "$@"
}

assert_no_release_branches() {
  [ -z "$(git for-each-ref refs/heads/release)" ]
  [ -z "$(remote_git for-each-ref refs/heads/release)" ]
}

# The remote branch holds exactly one bump commit over develop that touches
# only the given paths.
assert_released() {
  local version="$1"
  shift
  local branch="release/${version}" expected
  [ "$(remote_git rev-list --count "develop..${branch}")" -eq 1 ]
  [ "$(remote_git rev-parse "${branch}^")" = "$(remote_git rev-parse develop)" ]
  [ "$(remote_git log -1 --format=%s "$branch")" = "chore(release): bump version to ${version}" ]
  expected="$(printf '%s\n' "$@" | sort)"
  [ "$(remote_git diff --name-only develop "$branch" | sort)" = "$expected" ]
  [ "$(git symbolic-ref --short HEAD)" = "$branch" ]
  [ "$(git rev-parse HEAD)" = "$(remote_git rev-parse "$branch")" ]
  [ "$(git rev-parse --abbrev-ref --symbolic-full-name '@{upstream}')" = "origin/${branch}" ]
  [ -z "$(git status --porcelain)" ]
}

success_output() {
  printf "%s\n%s" \
    "Created 'release/$1' from 'origin/develop' with version $1 and pushed it to 'origin'." \
    "When the release is ready, run 'gitflow finish'."
}

reject_pushes() {
  printf '#!/bin/sh\necho "pushes are closed" >&2\nexit 1\n' >"${SCENARIO_REMOTE}/hooks/pre-receive"
  chmod +x "${SCENARIO_REMOTE}/hooks/pre-receive"
}

@test "start release in a text repo bumps the minor and pushes release/<v>" {
  commit_version text 1.4.2

  run --separate-stderr gitflow start release

  [ "$status" -eq 0 ]
  [ "$output" = "$(success_output 1.5.0)" ]
  [ -z "$stderr" ]
  assert_released 1.5.0 VERSION
  [ "$(remote_git show release/1.5.0:VERSION)" = "1.5.0" ]
}

@test "start release in a node repo bumps package.json and package-lock.json" {
  commit_version node 1.4.2

  run --separate-stderr gitflow start release

  [ "$status" -eq 0 ]
  [ "$output" = "$(success_output 1.5.0)" ]
  [ -z "$stderr" ]
  assert_released 1.5.0 package.json package-lock.json
  [[ "$(remote_git show release/1.5.0:package.json)" == *'"version": "1.5.0"'* ]]
  [ "$(remote_git show release/1.5.0:package-lock.json | grep -c '"version": "1.5.0"')" -eq 2 ]
}

@test "start release in a python repo bumps pyproject.toml" {
  commit_version python 1.4.2

  run --separate-stderr gitflow start release

  [ "$status" -eq 0 ]
  [ "$output" = "$(success_output 1.5.0)" ]
  [ -z "$stderr" ]
  assert_released 1.5.0 pyproject.toml
  [[ "$(remote_git show release/1.5.0:pyproject.toml)" == *'version = "1.5.0"'* ]]
}

@test "start release --major bumps the major" {
  commit_version text 1.4.2

  run --separate-stderr gitflow start release --major

  [ "$status" -eq 0 ]
  [ "$output" = "$(success_output 2.0.0)" ]
  assert_released 2.0.0 VERSION
}

@test "start release --version uses a greater explicit version" {
  commit_version text 1.4.2

  run --separate-stderr gitflow start release --version 1.7.0

  [ "$status" -eq 0 ]
  [ "$output" = "$(success_output 1.7.0)" ]
  assert_released 1.7.0 VERSION
}

@test "start release --version not greater than the current version exits 1 and creates nothing" {
  commit_version text 1.4.2

  run --separate-stderr gitflow start release --version 1.4.0

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: version 1.4.0 must be greater than the current version 1.4.2" ]
  assert_no_release_branches
  [ "$(git symbolic-ref --short HEAD)" = "main" ]
}

@test "start release --version with an invalid value exits 1 before touching git" {
  commit_version text 1.4.2

  run --separate-stderr gitflow start release --version 1.5

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: invalid version '1.5' (expected X.Y.Z)" ]
  assert_no_release_branches
}

@test "start release never reuses a version that is already tagged" {
  commit_version text 1.4.2
  git tag v1.5.0
  git push --quiet origin v1.5.0

  run --separate-stderr gitflow start release --version 1.5.0

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$(printf '%s\n' "$stderr" | tail -n 1)" = "gitflow: error: version 1.5.0 must be greater than the current version 1.5.0" ]
  assert_no_release_branches

  run --separate-stderr gitflow start release

  [ "$status" -eq 0 ]
  [ "$output" = "$(success_output 1.6.0)" ]
  assert_released 1.6.0 VERSION
}

@test "usage errors exit 2 and create nothing" {
  commit_version text 1.4.2
  local usage="gitflow: error: usage: gitflow start release [--major | --version X.Y.Z]"

  run --separate-stderr gitflow start release --major --version 3.0.0
  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: --major and --version are mutually exclusive" ]

  run --separate-stderr gitflow start release --version 3.0.0 --major
  [ "$status" -eq 2 ]
  [ "$stderr" = "gitflow: error: --major and --version are mutually exclusive" ]

  local args
  for args in "--minor" "1.5.0" "--version" "--major --major" "--major extra"; do
    # shellcheck disable=SC2086
    run --separate-stderr gitflow start release $args
    [ "$status" -eq 2 ]
    [ -z "$output" ]
    [ "$stderr" = "$usage" ]
  done
  assert_no_release_branches
}

@test "an open release branch on the remote exits 1 naming it" {
  commit_version text 1.4.2
  git push --quiet origin develop:refs/heads/release/1.5.0 develop:refs/heads/release/next

  run --separate-stderr gitflow start release

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: a release is already open on 'origin': release/1.5.0, release/next; finish it before starting another" ]
  [ -z "$(git for-each-ref refs/heads/release)" ]
  [ "$(git symbolic-ref --short HEAD)" = "main" ]
}

@test "an existing local release branch exits 1 and keeps the current branch" {
  commit_version text 1.4.2
  git branch --quiet release/1.5.0 main

  run --separate-stderr gitflow start release

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: branch 'release/1.5.0' already exists locally" ]
  [ "$(git symbolic-ref --short HEAD)" = "main" ]
  [ -z "$(remote_git for-each-ref refs/heads/release)" ]
}

@test "dirty working tree exits 1 and creates nothing" {
  commit_version text 1.4.2
  printf 'changed\n' >>README.md

  run --separate-stderr gitflow start release

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: working tree has uncommitted or untracked changes; commit or stash them first" ]
  assert_no_release_branches
}

@test "missing develop on the remote exits 1 naming it" {
  commit_version text 1.4.2
  git push --quiet origin --delete develop

  run --separate-stderr gitflow start release

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: branch 'origin/develop' not found; create 'develop' on 'origin' first" ]
  assert_no_release_branches
}

@test "push failure keeps the local branch and explains how to push it" {
  commit_version text 1.4.2
  reject_pushes

  run --separate-stderr gitflow start release

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$(printf '%s\n' "$stderr" | tail -n 1)" = "gitflow: error: could not push 'release/1.5.0' to 'origin'; the branch was kept locally, push it with 'git push -u origin release/1.5.0'" ]
  [ "$(git symbolic-ref --short HEAD)" = "release/1.5.0" ]
  [ "$(git rev-list --count origin/develop..release/1.5.0)" -eq 1 ]
  [ "$(git log -1 --format=%s release/1.5.0)" = "chore(release): bump version to 1.5.0" ]
  [ -z "$(remote_git for-each-ref refs/heads/release)" ]
}

@test "adapter failure restores the original branch and deletes the new one" {
  commit_version node 1.4.2
  printf '{ broken\n' >package-lock.json
  publish "chore: break the lock file"
  git switch --quiet -c feat/work main

  run --separate-stderr gitflow start release

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: invalid JSON in package-lock.json" ]
  [ "$(git symbolic-ref --short HEAD)" = "feat/work" ]
  [ -z "$(git status --porcelain)" ]
  [ "$(cat package-lock.json)" = "{ broken" ]
  assert_no_release_branches
}

@test "commit failure restores the original branch and deletes the new one" {
  commit_version text 1.4.2
  printf '#!/bin/sh\necho "commits are blocked" >&2\nexit 1\n' >.git/hooks/pre-commit
  chmod +x .git/hooks/pre-commit

  run --separate-stderr gitflow start release

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$(printf '%s\n' "$stderr" | tail -n 1)" = "gitflow: error: could not commit the version bump on 'release/1.5.0'" ]
  [ "$(git symbolic-ref --short HEAD)" = "main" ]
  [ -z "$(git status --porcelain)" ]
  [ "$(cat VERSION)" = "1.4.2" ]
  assert_no_release_branches
}

@test "version_file from the config is honoured" {
  mkdir config
  printf '1.4.2\n' >config/version.txt
  printf 'version_file=config/version.txt\n' >.gitflow-toolkit
  publish "chore: configure gitflow"

  run --separate-stderr gitflow start release

  [ "$status" -eq 0 ]
  [ "$output" = "$(success_output 1.5.0)" ]
  [ -z "$stderr" ]
  assert_released 1.5.0 config/version.txt
  [ "$(remote_git show release/1.5.0:config/version.txt)" = "1.5.0" ]
}

@test "start release --json reports branch, version, commit and push" {
  commit_version text 1.4.2

  run --separate-stderr gitflow start release --json

  [ "$status" -eq 0 ]
  [ "${#lines[@]}" -eq 1 ]
  [ "$(json_value "$output" ok)" = true ]
  [ "$(json_value "$output" result.branch)" = '"release/1.5.0"' ]
  [ "$(json_value "$output" result.type)" = '"release"' ]
  [ "$(json_value "$output" result.base)" = '"origin/develop"' ]
  [ "$(json_value "$output" result.version)" = '"1.5.0"' ]
  [ "$(json_value "$output" result.commit)" = "\"$(remote_git rev-parse release/1.5.0)\"" ]
  [ "$(json_value "$output" result.pushed)" = true ]
  [ "$stderr" = "$(success_output 1.5.0)" ]
  assert_released 1.5.0 VERSION
}

@test "start release --major --json reports the major version" {
  commit_version text 1.4.2

  run --separate-stderr gitflow start release --major --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.version)" = '"2.0.0"' ]
}

@test "start release --json after a failed push reports the kept local branch" {
  commit_version text 1.4.2
  reject_pushes

  run --separate-stderr gitflow start release --json

  [ "$status" -eq 1 ]
  [ "$(json_value "$output" ok)" = false ]
  [ "$(json_value "$output" result.branch)" = '"release/1.5.0"' ]
  [ "$(json_value "$output" result.version)" = '"1.5.0"' ]
  [ "$(json_value "$output" result.commit)" = "\"$(git rev-parse release/1.5.0)\"" ]
  [ "$(json_value "$output" result.pushed)" = false ]
  [ "$(json_value "$output" error.message)" = "\"could not push 'release/1.5.0' to 'origin'; the branch was kept locally, push it with 'git push -u origin release/1.5.0'\"" ]
}

@test "start release --json reports the version-file warning" {
  commit_version text 1.4.2
  git tag v1.6.0
  git push --quiet origin v1.6.0

  run --separate-stderr gitflow start release --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.version)" = '"1.7.0"' ]
  [ "$(json_value "$output" warnings)" = '["version file VERSION on origin/develop is 1.4.2, behind 1.6.0 from tag v1.6.0"]' ]
}
