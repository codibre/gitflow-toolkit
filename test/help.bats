#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
}

assert_overall_help() {
  [[ "$1" == *"usage: gitflow <command> [options]"* ]]
  local cmd
  for cmd in start finish sync tag status worktree help; do
    [[ "$1" == *"  ${cmd} "* ]]
  done
  [[ "$1" == *"-h, --help"* ]]
  [[ "$1" == *"--json"* ]]
  [[ "$1" == *"--version"* ]]
  [[ "$1" == *"Run 'gitflow help <command>' or 'gitflow <command> --help' for details."* ]]
}

@test "--help prints the overall usage on stdout" {
  run --separate-stderr gitflow --help

  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
  assert_overall_help "$output"
}

@test "-h prints the overall usage on stdout" {
  run --separate-stderr gitflow -h

  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
  assert_overall_help "$output"
}

@test "help prints the overall usage on stdout" {
  run --separate-stderr gitflow help

  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
  assert_overall_help "$output"
}

@test "no arguments prints the overall usage on stderr and exits 2" {
  run --separate-stderr gitflow

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  assert_overall_help "$stderr"
}

@test "start --help describes every type and option" {
  run --separate-stderr gitflow start --help

  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
  [[ "$output" == "usage: gitflow start feat|bugfix|chore|docs <name>"* ]]
  [[ "$output" == *"gitflow start release [--major | --version X.Y.Z]"* ]]
  [[ "$output" == *"gitflow start hotfix"* ]]
  [[ "$output" == *"--major"* ]]
  [[ "$output" == *"--version X.Y.Z"* ]]
  [[ "$output" == *'^[a-z0-9][a-z0-9._-]*$'* ]]
  [[ "$output" == *"chore(release): bump version to X.Y.Z"* ]]
}

@test "start -h and help start print the same text as start --help" {
  run --separate-stderr gitflow start --help
  local expected="$output"

  run --separate-stderr gitflow start -h
  [ "$status" -eq 0 ]
  [ "$output" = "$expected" ]

  run --separate-stderr gitflow help start
  [ "$status" -eq 0 ]
  [ "$output" = "$expected" ]
}

@test "--help after the command arguments shows that command's help" {
  run --separate-stderr gitflow start --help
  local expected="$output"

  run --separate-stderr gitflow start release --help

  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
  [ "$output" = "$expected" ]
}

@test "finish help describes pull request targets and merge methods" {
  run --separate-stderr gitflow finish --help

  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
  [[ "$output" == "usage: gitflow finish"* ]]
  [[ "$output" == *"merge commit"* ]]
  [[ "$output" == *"rebase"* ]]
  [[ "$output" == *"never merges"* ]]

  local expected="$output"
  run --separate-stderr gitflow help finish
  [ "$status" -eq 0 ]
  [ "$output" = "$expected" ]
}

@test "sync help describes the back-merge" {
  run --separate-stderr gitflow sync --help

  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
  [[ "$output" == "usage: gitflow sync"* ]]
  [[ "$output" == *"back-merge"* ]]
  [[ "$output" == *"merge commit"* ]]

  local expected="$output"
  run --separate-stderr gitflow help sync
  [ "$status" -eq 0 ]
  [ "$output" = "$expected" ]
}

@test "tag help describes the annotated tag" {
  run --separate-stderr gitflow tag --help

  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
  [[ "$output" == "usage: gitflow tag"* ]]
  [[ "$output" == *"<tag_prefix>X.Y.Z"* ]]
  [[ "$output" == *"CI"* ]]

  local expected="$output"
  run --separate-stderr gitflow help tag
  [ "$status" -eq 0 ]
  [ "$output" = "$expected" ]
}

@test "status help describes the read-only report, --fetch and --json" {
  run --separate-stderr gitflow status --help

  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
  [[ "$output" == "usage: gitflow status [--fetch] [--json]"* ]]
  [[ "$output" == *"--fetch"* ]]
  [[ "$output" == *"--json"* ]]
  [[ "$output" == *"never changes"* ]]

  local expected="$output"
  run --separate-stderr gitflow help status
  [ "$status" -eq 0 ]
  [ "$output" = "$expected" ]
}

@test "every command help mentions --json" {
  local cmd
  for cmd in start finish sync tag status worktree; do
    run --separate-stderr gitflow help "$cmd"
    [ "$status" -eq 0 ]
    [[ "$output" == *"--json"* ]] || { echo "no --json in $cmd"; return 1; }
  done
}

@test "help help and help --help describe the help command" {
  run --separate-stderr gitflow help help

  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
  [[ "$output" == "usage: gitflow help [<command>]"* ]]

  local expected="$output"
  run --separate-stderr gitflow help --help
  [ "$status" -eq 0 ]
  [ "$output" = "$expected" ]
}

@test "help for an unknown command exits 2" {
  run --separate-stderr gitflow help nope

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [[ "$stderr" == "gitflow: error: unknown command 'nope'"* ]]
}

@test "help with too many arguments exits 2" {
  run --separate-stderr gitflow help start finish

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [[ "$stderr" == "gitflow: error: usage: gitflow help [<command>]"* ]]
}

@test "help works outside a git repository" {
  mkdir -p "${BATS_TEST_TMPDIR}/norepo"
  cd "${BATS_TEST_TMPDIR}/norepo"
  export GIT_CEILING_DIRECTORIES="${BATS_TEST_TMPDIR}"

  run --separate-stderr gitflow finish --help
  [ "$status" -eq 0 ]
  [[ "$output" == "usage: gitflow finish"* ]]

  run --separate-stderr gitflow help tag
  [ "$status" -eq 0 ]
  [[ "$output" == "usage: gitflow tag"* ]]
}

@test "help text fits in 80 columns" {
  local cmd line
  for cmd in '' start finish sync tag status worktree help; do
    run --separate-stderr gitflow help ${cmd:+"$cmd"}
    [ "$status" -eq 0 ]
    while IFS= read -r line; do
      [ "${#line}" -le 80 ] || { echo "too long: $line"; return 1; }
    done <<<"$output"
  done
}

@test "--version still prints the toolkit version" {
  run --separate-stderr gitflow --version

  [ "$status" -eq 0 ]
  [ "$output" = "$(cat "${GITFLOW_ROOT}/VERSION")" ]
}

@test "worktree help describes the subcommands, layouts and keys" {
  run --separate-stderr gitflow worktree --help

  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
  [[ "$output" == "usage: gitflow worktree add <type> <name>"* ]]
  local word
  for word in "worktree list" "worktree path" container clone .bare "<clone>.worktrees" \
    worktree_root worktree_path "{type}" "{name}" "{branch}" --json \
    "worktree remove" "add release" "add hotfix" --major --version --no-bootstrap \
    --no-hooks --trust-hooks gitflow.trustHooks gitflow.worktreePostCreate \
    worktree_submodules worktree_post_create --force --delete-branch --offline GITFLOW_BRANCH; do
    [[ "$output" == *"$word"* ]] || { echo "missing: $word"; return 1; }
  done

  local expected="$output"
  run --separate-stderr gitflow help worktree
  [ "$status" -eq 0 ]
  [ "$output" = "$expected" ]
}
