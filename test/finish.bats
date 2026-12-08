#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  create_scenario
  export GH_STUB_LOG="${BATS_TEST_TMPDIR}/gh.log"
  STUB_BIN="${BATS_TEST_TMPDIR}/stub-bin"
  mkdir -p "$STUB_BIN"
  ln -s "${GITFLOW_ROOT}/test/helpers/gh-stub" "${STUB_BIN}/gh"
}

# Runs the CLI with PATH set to $1 inside the child only. The test bash is
# resolved to an absolute path first so it is reachable from any PATH.
run_cli_with_path() {
  local path="$1" test_bash
  shift
  test_bash="$(command -v "${GITFLOW_TEST_BASH:-bash}")"
  run --separate-stderr env PATH="$path" "$test_bash" "${GITFLOW_ROOT}/bin/gitflow" "$@"
}

with_gh_stub() {
  run_cli_with_path "${STUB_BIN}:${PATH}" "$@"
}

# A bin dir holding only the tools the CLI needs, so no real gh is reachable.
without_gh() {
  local bin="${BATS_TEST_TMPDIR}/no-gh-bin" tool
  mkdir -p "$bin"
  for tool in git dirname readlink cat mktemp rm; do
    ln -s "$(command -v "$tool")" "${bin}/${tool}"
  done
  ! PATH="$bin" command -v gh >/dev/null
  run_cli_with_path "$bin" "$@"
}

gh_log_line() {
  local IFS=$'\t'
  printf '%s' "$*"
}

# The stub writes newlines inside an argument as a literal \n.
expected_body() {
  local version="$1" main="${2:-main}" develop="${3:-develop}"
  printf '%s' "Release ${version}.\\n\\nMerge with a merge commit (not rebase or squash) so ${main} and ${develop} keep a shared history. After merging, run 'gitflow tag' on ${main} and 'gitflow sync'."
}

start_branch() {
  git switch --quiet -c "$1" "${2:-develop}"
  printf '%s\n' "$1" >change.txt
  git add change.txt
  git commit --quiet -m "chore: work on $1"
}

remote_sha() {
  git --git-dir="$SCENARIO_REMOTE" rev-parse --verify --quiet "refs/heads/$1"
}

assert_finish_requested() {
  local version="$1" branch="$2" main="${3:-main}" develop="${4:-develop}"
  [ "$(sed -n '1p' "$GH_STUB_LOG")" = "$(gh_log_line auth status)" ]
  [ "$(sed -n '2p' "$GH_STUB_LOG")" = "$(gh_log_line pr list --head "$branch" --base "$main" --state open --json url --jq '.[0].url')" ]
  [ "$(sed -n '3p' "$GH_STUB_LOG")" = "$(gh_log_line pr create --base "$main" --head "$branch" --title "chore(release): ${version}" --body "$(expected_body "$version" "$main" "$develop")")" ]
  [ "$(wc -l <"$GH_STUB_LOG" | tr -d ' ')" -eq 3 ]
}

reminder() {
  printf "Reminder: merge this pull request with a merge commit, then run 'gitflow tag' on '%s' and 'gitflow sync'." "${1:-main}"
}

@test "finish on release/<v> pushes the branch and opens the pull request to main" {
  start_branch release/1.5.0
  local main_before
  main_before="$(remote_sha main)"

  with_gh_stub finish

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '%s\n%s' "Pull request opened: https://github.com/o/r/pull/1" "$(reminder)")" ]
  [ -z "$stderr" ]
  assert_finish_requested 1.5.0 release/1.5.0
  [ "$(remote_sha release/1.5.0)" = "$(git rev-parse HEAD)" ]
  [ "$(remote_sha main)" = "$main_before" ]
}

@test "finish on hotfix/<v> opens the pull request with its version" {
  start_branch hotfix/1.0.25 main

  with_gh_stub finish

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '%s\n%s' "Pull request opened: https://github.com/o/r/pull/1" "$(reminder)")" ]
  [ -z "$stderr" ]
  assert_finish_requested 1.0.25 hotfix/1.0.25
  [ "$(remote_sha hotfix/1.0.25)" = "$(git rev-parse HEAD)" ]
}

@test "finish works when the branch already exists on the remote" {
  start_branch release/1.5.0
  git push --quiet origin release/1.5.0

  with_gh_stub finish

  [ "$status" -eq 0 ]
  assert_finish_requested 1.5.0 release/1.5.0
  [ "$(remote_sha release/1.5.0)" = "$(git rev-parse HEAD)" ]
}

@test "config main_branch and develop_branch are honoured as base and in the body" {
  git push --quiet origin main:refs/heads/master
  printf 'main_branch=master\ndevelop_branch=dev\n' >.gitflow-toolkit
  git add .gitflow-toolkit
  git commit --quiet -m "chore: configure gitflow"
  start_branch release/2.0.0 HEAD

  with_gh_stub finish

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '%s\n%s' "Pull request opened: https://github.com/o/r/pull/1" "$(reminder master)")" ]
  assert_finish_requested 2.0.0 release/2.0.0 master dev
}

@test "finish without gh pushes and prints the compare URL on a GitHub remote" {
  start_branch release/1.5.0
  git push --quiet origin release/1.5.0
  git remote set-url origin https://github.com/acme/app.git
  # Pushing to GitHub is impossible here; route the URL back to the bare repo.
  git config --global "url.${SCENARIO_REMOTE}.pushInsteadOf" https://github.com/acme/app.git
  git commit --quiet --allow-empty -m "chore: one more"

  without_gh finish

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '%s\n%s' "Open the pull request at: https://github.com/acme/app/compare/main...release/1.5.0?expand=1" "$(reminder)")" ]
  [ -z "$stderr" ]
  [ "$(remote_sha release/1.5.0)" = "$(git rev-parse HEAD)" ]
}

@test "finish without gh pushes and prints the branch pair on other hosts" {
  start_branch release/1.5.0

  without_gh finish

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '%s\n%s' "Open a pull request from 'release/1.5.0' into 'main' on your git host." "$(reminder)")" ]
  [ -z "$stderr" ]
  [ "$(remote_sha release/1.5.0)" = "$(git rev-parse HEAD)" ]
}

@test "finish reuses an already open pull request" {
  start_branch release/1.5.0
  export GH_STUB_EXISTING_URL="https://github.com/o/r/pull/7"

  with_gh_stub finish

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '%s\n%s' "Pull request already open: https://github.com/o/r/pull/7" "$(reminder)")" ]
  [ -z "$stderr" ]
  ! grep -q '^pr	create' "$GH_STUB_LOG"
}

@test "finish on an unsupported branch exits 1 and pushes nothing" {
  local branch
  for branch in main develop release/next hotfix/1.0 release/v1.5.0 feature/x fix/x; do
    git switch --quiet -C "$branch" develop
    git commit --quiet --allow-empty -m "chore: work on ${branch}"
    with_gh_stub finish
    [ "$status" -eq 1 ]
    [ -z "$output" ]
    [ "$stderr" = "gitflow: error: 'finish' applies to release/X.Y.Z, hotfix/X.Y.Z and feat|bugfix|chore|docs/<name> branches (current: '${branch}')" ]
  done
  [ ! -e "$GH_STUB_LOG" ]
  [ -z "$(git ls-remote --heads origin 'feature/*' 'fix/*' 'release/*' 'hotfix/*')" ]
}

@test "dirty working tree exits 1 and pushes nothing" {
  start_branch release/1.5.0
  printf 'changed\n' >>README.md

  with_gh_stub finish

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: working tree has uncommitted or untracked changes; commit or stash them first" ]
  [ -z "$(remote_sha release/1.5.0)" ]
  [ ! -e "$GH_STUB_LOG" ]
}

@test "extra argument exits 2" {
  start_branch release/1.5.0

  with_gh_stub finish 1.5.0

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: usage: gitflow finish" ]
  [ -z "$(remote_sha release/1.5.0)" ]
}

@test "push failure exits 1 without opening a pull request" {
  start_branch release/1.5.0
  git push --quiet origin release/1.5.0
  git reset --quiet --hard develop
  git commit --quiet --allow-empty -m "chore: diverge"

  with_gh_stub finish

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [[ "$stderr" == *"gitflow: error: could not push 'release/1.5.0' to 'origin'" ]]
  [ ! -e "$GH_STUB_LOG" ]
}

@test "missing remote exits 1" {
  start_branch release/1.5.0
  git remote remove origin

  with_gh_stub finish

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: remote 'origin' not found" ]
}

# Work branches: pull requests into develop, merged with rebase.

work_reminder() {
  printf '%s' "Reminder: merge this pull request with rebase."
}

start_work_branch() {
  local branch="$1" base="$2" subject
  shift 2
  git switch --quiet -c "$branch" "$base"
  for subject in "$@"; do
    git commit --quiet --allow-empty -m "$subject"
  done
}

assert_work_pr_requested() {
  local branch="$1" develop="$2" title="$3" body="$4"
  [ "$(sed -n '1p' "$GH_STUB_LOG")" = "$(gh_log_line auth status)" ]
  [ "$(sed -n '2p' "$GH_STUB_LOG")" = "$(gh_log_line pr list --head "$branch" --base "$develop" --state open --json url --jq '.[0].url')" ]
  [ "$(sed -n '3p' "$GH_STUB_LOG")" = "$(gh_log_line pr create --base "$develop" --head "$branch" --title "$title" --body "$body")" ]
  [ "$(wc -l <"$GH_STUB_LOG" | tr -d ' ')" -eq 3 ]
}

@test "finish on feat/<name> pushes it and opens a pull request to develop" {
  start_work_branch feat/x develop "feat(cli): add the thing" "fix(cli): handle the edge"
  local develop_before
  develop_before="$(remote_sha develop)"

  with_gh_stub finish

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '%s\n%s' "Pull request opened: https://github.com/o/r/pull/1" "$(work_reminder)")" ]
  [ -z "$stderr" ]
  assert_work_pr_requested feat/x develop "feat(cli): add the thing" \
    '- feat(cli): add the thing\n- fix(cli): handle the edge\n\nMerge with rebase.'
  [ "$(remote_sha feat/x)" = "$(git rev-parse HEAD)" ]
  [ "$(remote_sha develop)" = "$develop_before" ]
}

@test "finish on bugfix, chore and docs branches opens a pull request to develop" {
  local kind
  for kind in bugfix chore docs; do
    rm -f "$GH_STUB_LOG"
    start_work_branch "${kind}/y" develop "${kind}: only change"

    with_gh_stub finish

    [ "$status" -eq 0 ]
    [ "$output" = "$(printf '%s\n%s' "Pull request opened: https://github.com/o/r/pull/1" "$(work_reminder)")" ]
    [ -z "$stderr" ]
    assert_work_pr_requested "${kind}/y" develop "${kind}: only change" "- ${kind}: only change\\n\\nMerge with rebase."
    [ "$(remote_sha "${kind}/y")" = "$(git rev-parse HEAD)" ]
  done
}

@test "finish on a work branch without commits beyond develop exits 1 and pushes nothing" {
  git switch --quiet -c feat/empty develop

  with_gh_stub finish

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: nothing to finish: 'feat/empty' has no commits beyond 'origin/develop'" ]
  [ -z "$(remote_sha feat/empty)" ]
  [ ! -e "$GH_STUB_LOG" ]
}

@test "finish on a work branch compares with the fetched remote develop" {
  start_work_branch feat/x develop "feat: already merged"
  git push --quiet origin feat/x:develop
  git fetch --quiet origin
  git update-ref refs/remotes/origin/develop "$(git rev-parse HEAD~1)"

  with_gh_stub finish

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: nothing to finish: 'feat/x' has no commits beyond 'origin/develop'" ]
  [ ! -e "$GH_STUB_LOG" ]
}

@test "finish on a work branch exits 1 when the remote develop is missing" {
  start_work_branch feat/x develop "feat: something"
  git push --quiet origin --delete develop

  with_gh_stub finish

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: branch 'origin/develop' not found on 'origin'" ]
  [ -z "$(remote_sha feat/x)" ]
  [ ! -e "$GH_STUB_LOG" ]
}

@test "finish on a work branch without gh pushes and prints the branch pair" {
  start_work_branch feat/x develop "feat: something"

  without_gh finish

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '%s\n%s' "Open a pull request from 'feat/x' into 'develop' on your git host." "$(work_reminder)")" ]
  [ -z "$stderr" ]
  [ "$(remote_sha feat/x)" = "$(git rev-parse HEAD)" ]
}

@test "config develop_branch is honoured as the base of work branch pull requests" {
  printf 'develop_branch=dev\n' >.gitflow-toolkit
  git add .gitflow-toolkit
  git commit --quiet -m "chore: configure gitflow"
  git push --quiet origin main:dev
  start_work_branch docs/readme HEAD "docs: explain the flow"

  with_gh_stub finish

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '%s\n%s' "Pull request opened: https://github.com/o/r/pull/1" "$(work_reminder)")" ]
  assert_work_pr_requested docs/readme dev "docs: explain the flow" '- docs: explain the flow\n\nMerge with rebase.'
}

# JSON output (--json).

@test "finish --json reports the pushed branch and the created pull request" {
  start_branch release/1.5.0

  with_gh_stub finish --json

  [ "$status" -eq 0 ]
  [ "${#lines[@]}" -eq 1 ]
  [ "$(json_value "$output" command)" = '"finish"' ]
  [ "$(json_value "$output" result)" = '{"base":"main","head":"release/1.5.0","mergeMethod":"merge","pushed":true,"pullRequest":{"url":"https://github.com/o/r/pull/1","state":"created"},"compareUrl":null}' ]
  [ "$stderr" = "$(printf '%s\n%s' "Pull request opened: https://github.com/o/r/pull/1" "$(reminder)")" ]
  assert_finish_requested 1.5.0 release/1.5.0
}

@test "finish --json reports an existing pull request" {
  start_branch release/1.5.0
  export GH_STUB_EXISTING_URL="https://github.com/o/r/pull/7"

  with_gh_stub finish --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.pullRequest)" = '{"url":"https://github.com/o/r/pull/7","state":"existing"}' ]
  [ "$(json_value "$output" result.compareUrl)" = null ]
}

@test "finish --json on a work branch reports the rebase merge method" {
  start_work_branch feat/x develop "feat(cli): add the thing"

  with_gh_stub finish --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.base)" = '"develop"' ]
  [ "$(json_value "$output" result.head)" = '"feat/x"' ]
  [ "$(json_value "$output" result.mergeMethod)" = '"rebase"' ]
  [ "$(json_value "$output" result.pushed)" = true ]
}

@test "finish --json without gh reports the compare URL on a GitHub remote" {
  start_branch release/1.5.0
  git push --quiet origin release/1.5.0
  git remote set-url origin https://github.com/acme/app.git
  git config --global "url.${SCENARIO_REMOTE}.pushInsteadOf" https://github.com/acme/app.git

  without_gh finish --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.pullRequest)" = null ]
  [ "$(json_value "$output" result.compareUrl)" = '"https://github.com/acme/app/compare/main...release/1.5.0?expand=1"' ]
  [ "$stderr" = "$(printf '%s\n%s' "Open the pull request at: https://github.com/acme/app/compare/main...release/1.5.0?expand=1" "$(reminder)")" ]
}

@test "finish --json without gh on another host reports neither URL" {
  start_branch release/1.5.0

  without_gh finish --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.pullRequest)" = null ]
  [ "$(json_value "$output" result.compareUrl)" = null ]
}

@test "finish --json reports the unauthenticated gh warning" {
  start_branch release/1.5.0
  export GH_STUB_AUTH_STATUS=1

  with_gh_stub finish --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" warnings)" = "[\"gh is not authenticated; run 'gh auth login' to open pull requests automatically\"]" ]
  [ "$(json_value "$output" result.pullRequest)" = null ]
}

@test "finish --json runs gh without color and strips a trailing CR from its URL" {
  start_branch release/1.5.0
  export GH_STUB_ENV_LOG="${BATS_TEST_TMPDIR}/gh-env.log"
  export GH_FORCE_TTY=1
  export GH_STUB_CREATE_URL=$'https://github.com/o/r/pull/9\r'

  with_gh_stub finish --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.pullRequest.url)" = '"https://github.com/o/r/pull/9"' ]
  [ "$(sort -u "$GH_STUB_ENV_LOG")" = "NO_COLOR=1 GH_FORCE_TTY=<unset>" ]
}

@test "finish without --json leaves the gh environment alone" {
  start_branch release/1.5.0
  unset NO_COLOR
  export GH_STUB_ENV_LOG="${BATS_TEST_TMPDIR}/gh-env.log"
  export GH_FORCE_TTY=1

  with_gh_stub finish

  [ "$status" -eq 0 ]
  [ "$(sort -u "$GH_STUB_ENV_LOG")" = "NO_COLOR=<unset> GH_FORCE_TTY=1" ]
}

@test "finish --json after a failed push reports pushed false" {
  start_branch release/1.5.0
  git push --quiet origin release/1.5.0
  git reset --quiet --hard develop
  git commit --quiet --allow-empty -m "chore: diverge"

  with_gh_stub finish --json

  [ "$status" -eq 1 ]
  [ "$(json_value "$output" result.pushed)" = false ]
  [ "$(json_value "$output" result.head)" = '"release/1.5.0"' ]
  [ "$(json_value "$output" error.message)" = "\"could not push 'release/1.5.0' to 'origin'\"" ]
}
