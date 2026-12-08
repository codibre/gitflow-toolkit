#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  create_scenario
  printf '1.0.24\n' >VERSION
  git add VERSION
  git commit --quiet -m "chore: set version 1.0.24"
  git push --quiet origin main
  # develop moves ahead so a hotfix based on it would be detected.
  git switch --quiet develop
  git merge --quiet --ff-only main
  printf '1.1.0\n' >VERSION
  git commit --quiet -am "chore: start 1.1.0 on develop"
  git push --quiet origin develop
  git switch --quiet main
}

remote_git() {
  git --git-dir="$SCENARIO_REMOTE" "$@"
}

success_output() {
  printf "%s\n%s" \
    "Created 'hotfix/$1' from 'origin/${2:-main}' with version $1 and pushed it to 'origin'." \
    "When the fix is ready, run 'gitflow finish'."
}

# One bump commit over the remote main, checked out and tracking the remote.
assert_hotfix() {
  local version="$1" main="${2:-main}" branch="hotfix/$1"
  [ "$(remote_git rev-list --count "${main}..${branch}")" -eq 1 ]
  [ "$(remote_git rev-parse "${branch}^")" = "$(remote_git rev-parse "$main")" ]
  [ "$(remote_git log -1 --format=%s "$branch")" = "chore(release): bump version to ${version}" ]
  [ "$(remote_git diff --name-only "$main" "$branch")" = "VERSION" ]
  [ "$(remote_git show "${branch}:VERSION")" = "$version" ]
  [ "$(git symbolic-ref --short HEAD)" = "$branch" ]
  [ "$(git rev-parse HEAD)" = "$(remote_git rev-parse "$branch")" ]
  [ "$(git rev-parse --abbrev-ref --symbolic-full-name '@{upstream}')" = "origin/${branch}" ]
  [ -z "$(git status --porcelain)" ]
}

install_pre_receive() {
  printf '#!/bin/sh\n%s\n' "$1" >"${SCENARIO_REMOTE}/hooks/pre-receive"
  chmod +x "${SCENARIO_REMOTE}/hooks/pre-receive"
}

@test "start hotfix bumps the patch of main and pushes hotfix/<v>" {
  run --separate-stderr gitflow start hotfix

  [ "$status" -eq 0 ]
  [ "$output" = "$(success_output 1.0.25)" ]
  [ -z "$stderr" ]
  assert_hotfix 1.0.25
}

@test "a hotfix branch already on the remote takes the next patch" {
  git push --quiet origin main:refs/heads/hotfix/1.0.25

  run --separate-stderr gitflow start hotfix

  [ "$status" -eq 0 ]
  [ "$output" = "$(success_output 1.0.26)" ]
  [ "$stderr" = "gitflow: warning: version file VERSION on origin/main is 1.0.24, behind 1.0.25 from remote branch hotfix/1.0.25" ]
  assert_hotfix 1.0.26
  [ "$(remote_git rev-parse hotfix/1.0.25)" = "$(remote_git rev-parse main)" ]
}

@test "a tagged version is skipped" {
  git tag v1.0.25 main
  git push --quiet origin v1.0.25

  run --separate-stderr gitflow start hotfix

  [ "$status" -eq 0 ]
  [ "$output" = "$(success_output 1.0.26)" ]
  [ "$stderr" = "gitflow: warning: version file VERSION on origin/main is 1.0.24, behind 1.0.25 from tag v1.0.25" ]
  assert_hotfix 1.0.26
}

@test "an open release branch does not change the hotfix version" {
  git push --quiet origin develop:refs/heads/release/1.1.0

  run --separate-stderr gitflow start hotfix

  [ "$status" -eq 0 ]
  [ "$output" = "$(success_output 1.0.25)" ]
  [ -z "$stderr" ]
  assert_hotfix 1.0.25
}

@test "start hotfix branches from remote main even when local main is behind" {
  local other="${BATS_TEST_TMPDIR}/other" stale_main
  git clone --quiet --branch main "$SCENARIO_REMOTE" "$other"
  (
    cd "$other" || exit 1
    printf 'ahead\n' >ahead.txt
    git add ahead.txt
    git commit --quiet -m "chore: move main ahead"
    git push --quiet origin main
  )
  stale_main="$(git rev-parse main)"

  run --separate-stderr gitflow start hotfix

  [ "$status" -eq 0 ]
  [ "$output" = "$(success_output 1.0.25)" ]
  assert_hotfix 1.0.25
  [ "$(git rev-parse main)" = "$stale_main" ]
  [ -f ahead.txt ]
}

# The hook simulates a concurrent `gitflow start hotfix`: it creates the
# pushed hotfix ref itself and rejects this push. Ref updates are refused
# inside the push quarantine, so the hook leaves it first.
@test "a hotfix branch created on the remote meanwhile restores the repo and asks to run again" {
  install_pre_receive 'while read -r old new ref; do
  case "$ref" in
    refs/heads/hotfix/*)
      unset GIT_QUARANTINE_PATH
      git update-ref "$ref" refs/heads/main
      echo "simulated concurrent push" >&2
      exit 1
      ;;
  esac
done'
  git switch --quiet -c feat/work main

  run --separate-stderr gitflow start hotfix

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$(printf '%s\n' "$stderr" | tail -n 1)" = "gitflow: error: 'hotfix/1.0.25' was created on 'origin' meanwhile; run 'gitflow start hotfix' again" ]
  [ "$(git symbolic-ref --short HEAD)" = "feat/work" ]
  [ -z "$(git for-each-ref refs/heads/hotfix)" ]
  [ -z "$(git status --porcelain)" ]
  [ "$(remote_git rev-parse hotfix/1.0.25)" = "$(remote_git rev-parse main)" ]
}

@test "other push failures keep the local branch" {
  install_pre_receive 'echo "pushes are closed" >&2; exit 1'

  run --separate-stderr gitflow start hotfix

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$(printf '%s\n' "$stderr" | tail -n 1)" = "gitflow: error: could not push 'hotfix/1.0.25' to 'origin'; the branch was kept locally, push it with 'git push -u origin hotfix/1.0.25'" ]
  [ "$(git symbolic-ref --short HEAD)" = "hotfix/1.0.25" ]
  [ "$(git log -1 --format=%s hotfix/1.0.25)" = "chore(release): bump version to 1.0.25" ]
  [ -z "$(remote_git for-each-ref refs/heads/hotfix)" ]
}

@test "config main_branch is honoured" {
  printf 'main_branch=master\n' >.gitflow-toolkit
  git add .gitflow-toolkit
  git commit --quiet -m "chore: configure gitflow"
  git push --quiet origin main:refs/heads/master
  remote_git update-ref -d refs/heads/main

  run --separate-stderr gitflow start hotfix

  [ "$status" -eq 0 ]
  [ "$output" = "$(success_output 1.0.25 master)" ]
  [ -z "$stderr" ]
  assert_hotfix 1.0.25 master
}

@test "missing main on the remote exits 1 naming it" {
  remote_git update-ref -d refs/heads/main

  run --separate-stderr gitflow start hotfix

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: branch 'origin/main' not found; create 'main' on 'origin' first" ]
  [ -z "$(git for-each-ref refs/heads/hotfix)" ]
}

@test "an existing local hotfix branch exits 1 and keeps the current branch" {
  git branch --quiet hotfix/1.0.25 main

  run --separate-stderr gitflow start hotfix

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: branch 'hotfix/1.0.25' already exists locally" ]
  [ "$(git symbolic-ref --short HEAD)" = "main" ]
  [ -z "$(remote_git for-each-ref refs/heads/hotfix)" ]
}

@test "any argument exits 2 and creates nothing" {
  local arg
  for arg in 1.0.25 --major --version; do
    run --separate-stderr gitflow start hotfix "$arg"
    [ "$status" -eq 2 ]
    [ -z "$output" ]
    [ "$stderr" = "gitflow: error: usage: gitflow start hotfix" ]
  done
  [ -z "$(git for-each-ref refs/heads/hotfix)" ]
  [ -z "$(remote_git for-each-ref refs/heads/hotfix)" ]
}

@test "start hotfix --json reports the hotfix branch" {
  run --separate-stderr gitflow start hotfix --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.branch)" = '"hotfix/1.0.25"' ]
  [ "$(json_value "$output" result.type)" = '"hotfix"' ]
  [ "$(json_value "$output" result.base)" = '"origin/main"' ]
  [ "$(json_value "$output" result.version)" = '"1.0.25"' ]
  [ "$(json_value "$output" result.commit)" = "\"$(remote_git rev-parse hotfix/1.0.25)\"" ]
  [ "$(json_value "$output" result.pushed)" = true ]
  assert_hotfix 1.0.25
}
