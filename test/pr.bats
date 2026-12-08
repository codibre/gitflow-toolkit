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

# Runs pr_open with PATH set to $1 (inside the child, so bats itself keeps
# its own PATH). The test bash is resolved to an absolute path first so it
# is still reachable when PATH has no bash on it.
run_pr_open() {
  local path="$1" test_bash
  shift
  test_bash="$(command -v "${GITFLOW_TEST_BASH:-bash}")"
  run --separate-stderr "$test_bash" -c \
    'set -euo pipefail; PATH="$1"; shift; . "$GITFLOW_ROOT/lib/core.sh"; . "$GITFLOW_ROOT/lib/json.sh"; . "$GITFLOW_ROOT/lib/git.sh"; . "$GITFLOW_ROOT/lib/pr.sh"; pr_open "$@"' \
    _ "$path" "$@"
}

with_gh_stub() {
  run_pr_open "${STUB_BIN}:${PATH}" "$@"
}

# A bin dir holding only the tools pr_open needs, so no real gh is reachable.
without_gh() {
  local bin="${BATS_TEST_TMPDIR}/no-gh-bin"
  mkdir -p "$bin"
  ln -s "$(command -v git)" "${bin}/git"
  ln -s "$(command -v bash)" "${bin}/bash"
  ! PATH="$bin" command -v gh >/dev/null
  run_pr_open "$bin" "$@"
}

# The stub logs one line per call: arguments joined by tabs, newlines
# inside an argument written as a literal \n.
gh_log_line() {
  local IFS=$'\t'
  printf '%s' "$*"
}

@test "pr_open creates the pull request with the exact arguments" {
  with_gh_stub main release/1.5.0 "chore(release): 1.5.0" $'Release 1.5.0\n\nMerge with a merge commit.'

  [ "$status" -eq 0 ]
  [ "$output" = "Pull request opened: https://github.com/o/r/pull/1" ]
  [ -z "$stderr" ]
  [ "$(sed -n '1p' "$GH_STUB_LOG")" = "$(gh_log_line auth status)" ]
  [ "$(sed -n '2p' "$GH_STUB_LOG")" = "$(gh_log_line pr list --head release/1.5.0 --base main --state open --json url --jq '.[0].url')" ]
  [ "$(sed -n '3p' "$GH_STUB_LOG")" = "$(gh_log_line pr create --base main --head release/1.5.0 --title "chore(release): 1.5.0" --body 'Release 1.5.0\n\nMerge with a merge commit.')" ]
  [ "$(wc -l <"$GH_STUB_LOG" | tr -d ' ')" -eq 3 ]
}

@test "pr_open uses the last non-empty line gh prints as the URL" {
  export GH_STUB_CREATE_URL=$'Creating pull request for main into develop\n\nhttps://github.com/o/r/pull/42\n'

  with_gh_stub develop main "chore(release): back-merge main into develop" "body"

  [ "$status" -eq 0 ]
  [ "$output" = "Pull request opened: https://github.com/o/r/pull/42" ]
}

@test "pr_open reuses an already open pull request without creating one" {
  export GH_STUB_EXISTING_URL="https://github.com/o/r/pull/7"

  with_gh_stub main hotfix/1.2.1 "chore(release): 1.2.1" "body"

  [ "$status" -eq 0 ]
  [ "$output" = "Pull request already open: https://github.com/o/r/pull/7" ]
  [ -z "$stderr" ]
  ! grep -q '^pr	create' "$GH_STUB_LOG"
}

@test "pr_open warns and falls back when gh is not authenticated" {
  export GH_STUB_AUTH_STATUS=1
  git remote set-url origin git@github.com:acme/app.git

  with_gh_stub main release/1.5.0 "chore(release): 1.5.0" "body"

  [ "$status" -eq 0 ]
  [ "$output" = "Open the pull request at: https://github.com/acme/app/compare/main...release/1.5.0?expand=1" ]
  [ "$stderr" = "gitflow: warning: gh is not authenticated; run 'gh auth login' to open pull requests automatically" ]
  [ "$(cat "$GH_STUB_LOG")" = "$(gh_log_line auth status)" ]
}

@test "pr_open prints the compare URL without gh on a GitHub remote" {
  git remote set-url origin https://github.com/acme/app.git

  without_gh develop main "chore(release): back-merge main into develop" "body"

  [ "$status" -eq 0 ]
  [ "$output" = "Open the pull request at: https://github.com/acme/app/compare/develop...main?expand=1" ]
  [ -z "$stderr" ]
}

@test "pr_open prints the branch pair without gh on a non-GitHub remote" {
  without_gh main release/1.5.0 "chore(release): 1.5.0" "body"

  [ "$status" -eq 0 ]
  [ "$output" = "Open a pull request from 'release/1.5.0' into 'main' on your git host." ]
  [ -z "$stderr" ]
}

@test "pr_open fails when gh cannot create the pull request" {
  export GH_STUB_CREATE_STATUS=1

  with_gh_stub main release/1.5.0 "chore(release): 1.5.0" "body"

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "$(printf '%s\n%s' "gh-stub: pr create failed" "gitflow: error: could not open a pull request from 'release/1.5.0' into 'main'")" ]
}

@test "pr_open fails when gh cannot list pull requests" {
  export GH_STUB_LIST_STATUS=1

  with_gh_stub main release/1.5.0 "chore(release): 1.5.0" "body"

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "$(printf '%s\n%s' "gh-stub: pr list failed" "gitflow: error: could not look up pull requests from 'release/1.5.0' into 'main'")" ]
  ! grep -q '^pr	create' "$GH_STUB_LOG"
}

@test "pr_open does not push the head branch" {
  git switch --quiet -c release/1.5.0

  with_gh_stub main release/1.5.0 "chore(release): 1.5.0" "body"

  [ "$status" -eq 0 ]
  ! git ls-remote --exit-code --heads origin release/1.5.0
}
