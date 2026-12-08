#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  create_scenario
  export GH_STUB_LOG="${BATS_TEST_TMPDIR}/gh.log"
  STUB_BIN="${BATS_TEST_TMPDIR}/stub-bin"
  mkdir -p "$STUB_BIN"
  ln -s "${GITFLOW_ROOT}/test/helpers/gh-stub" "${STUB_BIN}/gh"
  export PATH="${STUB_BIN}:${PATH}"
}

# The stub logs one line per call: arguments joined by tabs, newlines
# inside an argument written as a literal \n.
gh_log_line() {
  local IFS=$'\t'
  printf '%s' "$*"
}

sync_body() {
  printf '%s' "Bring the changes released on $1 back into $2.\n\nMerge with a merge commit (not rebase or squash) so both branches keep a shared history."
}

assert_pr_created() {
  local base="$1" head="$2"
  [ "$(sed -n '3p' "$GH_STUB_LOG")" = "$(gh_log_line pr create --base "$base" --head "$head" --title "chore(release): back-merge ${head} into ${base}" --body "$(sync_body "$head" "$base")")" ]
  [ "$(wc -l <"$GH_STUB_LOG" | tr -d ' ')" -eq 3 ]
}

assert_opened_output() {
  [ "$output" = "$(printf '%s\n%s' "Pull request opened: https://github.com/o/r/pull/1" "Reminder: merge this pull request with a merge commit.")" ]
}

# Commits on the local branch $1 and pushes it.
push_commit() {
  git switch --quiet "$1"
  printf '%s\n' "$2" >"$2.txt"
  git add "$2.txt"
  git commit --quiet -m "fix: $2"
  git push --quiet origin "$1"
}

push_remote_branch() {
  git push --quiet origin "$1:refs/heads/$2"
}

@test "sync opens the back-merge pull request from main into develop" {
  push_commit main hotfix

  run --separate-stderr gitflow sync

  [ "$status" -eq 0 ]
  assert_opened_output
  [ -z "$stderr" ]
  assert_pr_created develop main
}

@test "sync targets the open release branch instead of develop" {
  push_remote_branch develop release/1.5.0
  push_commit main hotfix

  run --separate-stderr gitflow sync

  [ "$status" -eq 0 ]
  assert_opened_output
  assert_pr_created release/1.5.0 main
}

@test "sync ignores release branches that are not a semantic version" {
  push_remote_branch develop release/next
  push_commit main hotfix

  run --separate-stderr gitflow sync

  [ "$status" -eq 0 ]
  assert_pr_created develop main
}

@test "sync fails when more than one release branch is open" {
  push_remote_branch develop release/1.5.0
  push_remote_branch develop release/1.6.0
  push_commit main hotfix

  run --separate-stderr gitflow sync

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: more than one release branch is open: release/1.5.0 release/1.6.0" ]
  [ ! -e "$GH_STUB_LOG" ]
}

@test "sync exits zero without a pull request when there is nothing to sync" {
  run --separate-stderr gitflow sync

  [ "$status" -eq 0 ]
  [ "$output" = "Nothing to sync: 'develop' already contains 'main'." ]
  [ -z "$stderr" ]
  [ ! -e "$GH_STUB_LOG" ]
}

@test "sync compares the target with main on the remote" {
  push_remote_branch develop release/1.5.0
  push_commit main hotfix
  push_remote_branch main release/1.5.0

  run --separate-stderr gitflow sync

  [ "$status" -eq 0 ]
  [ "$output" = "Nothing to sync: 'release/1.5.0' already contains 'main'." ]
  [ ! -e "$GH_STUB_LOG" ]
}

@test "sync prints the fallback when gh is not installed" {
  push_commit main hotfix
  local bin="${BATS_TEST_TMPDIR}/no-gh-bin" test_bash tool
  test_bash="$(command -v "${GITFLOW_TEST_BASH:-bash}")"
  mkdir -p "$bin"
  for tool in git bash dirname; do
    ln -s "$(command -v "$tool")" "${bin}/${tool}"
  done
  ! PATH="$bin" command -v gh >/dev/null

  run --separate-stderr env PATH="$bin" "$test_bash" "${GITFLOW_ROOT}/bin/gitflow" sync

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '%s\n%s' "Open a pull request from 'main' into 'develop' on your git host." "Reminder: merge this pull request with a merge commit.")" ]
  [ -z "$stderr" ]
}

@test "sync honours the configured main and develop branch names" {
  push_remote_branch main master
  push_remote_branch develop dev
  git switch --quiet -c master origin/master
  printf 'main_branch=master\ndevelop_branch=dev\n' >.gitflow-toolkit
  git add .gitflow-toolkit
  git commit --quiet -m "chore: configure gitflow"
  git push --quiet origin master

  run --separate-stderr gitflow sync

  [ "$status" -eq 0 ]
  assert_opened_output
  assert_pr_created dev master
}

@test "sync works with a dirty tree from a feature branch" {
  push_commit main hotfix
  git switch --quiet -c feat/wip develop
  printf 'dirty\n' >>README.md
  printf 'untracked\n' >untracked.txt

  run --separate-stderr gitflow sync

  [ "$status" -eq 0 ]
  assert_pr_created develop main
  [ "$(git symbolic-ref --short HEAD)" = "feat/wip" ]
  [ -n "$(git status --porcelain)" ]
}

@test "sync never pushes" {
  push_commit main hotfix
  git switch --quiet develop
  git commit --quiet --allow-empty -m "chore: local only"
  local remote_develop
  remote_develop="$(git rev-parse origin/develop)"

  run --separate-stderr gitflow sync

  [ "$status" -eq 0 ]
  [ "$(git ls-remote origin refs/heads/develop | cut -f1)" = "$remote_develop" ]
}

@test "sync fails naming the main branch when it is missing on the remote" {
  printf 'main_branch=trunk\n' >.gitflow-toolkit

  run --separate-stderr gitflow sync

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: branch 'origin/trunk' not found on 'origin'" ]
}

@test "sync fails naming the develop branch when it is missing on the remote" {
  printf 'develop_branch=dev\n' >.gitflow-toolkit

  run --separate-stderr gitflow sync

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: branch 'origin/dev' not found on 'origin'" ]
}

@test "sync rejects extra arguments with exit 2" {
  run --separate-stderr gitflow sync develop

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: usage: gitflow sync" ]
  [ ! -e "$GH_STUB_LOG" ]
}

@test "sync --json with nothing to sync reports upToDate" {
  run --separate-stderr gitflow sync --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" command)" = '"sync"' ]
  [ "$(json_value "$output" result)" = '{"base":"develop","head":"main","mergeMethod":"merge","upToDate":true,"pullRequest":null,"compareUrl":null}' ]
  [ "$stderr" = "Nothing to sync: 'develop' already contains 'main'." ]
}

@test "sync --json reports the back-merge pull request" {
  push_commit main hotfix
  push_remote_branch develop release/1.5.0

  run --separate-stderr gitflow sync --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result)" = '{"base":"release/1.5.0","head":"main","mergeMethod":"merge","upToDate":false,"pullRequest":{"url":"https://github.com/o/r/pull/1","state":"created"},"compareUrl":null}' ]
}

@test "sync --json with two open releases reports the error" {
  push_remote_branch develop release/1.5.0
  push_remote_branch develop release/1.6.0

  run --separate-stderr gitflow sync --json

  [ "$status" -eq 1 ]
  [ "$(json_value "$output" error.message)" = '"more than one release branch is open: release/1.5.0 release/1.6.0"' ]
}
