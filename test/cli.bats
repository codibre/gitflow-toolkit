#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
}

@test "--version prints the toolkit version" {
  run --separate-stderr gitflow --version

  [ "$status" -eq 0 ]
  [ "$output" = "$(cat "${GITFLOW_ROOT}/VERSION")" ]
}

@test "unknown command exits 2 with an error on stderr" {
  run --separate-stderr gitflow frobnicate

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [[ "$stderr" == "gitflow: error: unknown command 'frobnicate'"* ]]
}

@test "no arguments exits 2 with the overall usage on stderr" {
  run --separate-stderr gitflow

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [[ "$stderr" == *"usage: gitflow <command> [options]"* ]]
  [[ "$stderr" == *"Run 'gitflow help <command>'"* ]]
}

@test "works when invoked through a symlink" {
  mkdir -p "${BATS_TEST_TMPDIR}/bin"
  ln -s "${GITFLOW_ROOT}/bin/gitflow" "${BATS_TEST_TMPDIR}/bin/gitflow"

  run --separate-stderr "${GITFLOW_TEST_BASH:-bash}" "${BATS_TEST_TMPDIR}/bin/gitflow" --version

  [ "$status" -eq 0 ]
  [ "$output" = "$(cat "${GITFLOW_ROOT}/VERSION")" ]
}

@test "works through a relative symlink chain" {
  mkdir -p "${BATS_TEST_TMPDIR}/a" "${BATS_TEST_TMPDIR}/b"
  ln -s "${GITFLOW_ROOT}/bin/gitflow" "${BATS_TEST_TMPDIR}/a/gitflow"
  ln -s ../a/gitflow "${BATS_TEST_TMPDIR}/b/gitflow"

  run --separate-stderr "${GITFLOW_TEST_BASH:-bash}" "${BATS_TEST_TMPDIR}/b/gitflow" --version

  [ "$status" -eq 0 ]
  [ "$output" = "$(cat "${GITFLOW_ROOT}/VERSION")" ]
}

@test "scenario builder creates main and develop on the remote" {
  create_scenario

  run git ls-remote --heads origin
  [ "$status" -eq 0 ]
  [[ "$output" == *"refs/heads/main"* ]]
  [[ "$output" == *"refs/heads/develop"* ]]
  [ "$(git rev-parse --abbrev-ref HEAD)" = "main" ]
}

@test "internal function names are not exposed as commands" {
  run --separate-stderr gitflow config_load

  [ "$status" -eq 2 ]
  [[ "$stderr" == "gitflow: error: unknown command 'config_load'"* ]]
}

@test "a lib function prefixed like a command is not exposed" {
  run --separate-stderr gitflow 'start;true'

  [ "$status" -eq 2 ]
  [[ "$stderr" == "gitflow: error: unknown command 'start;true'"* ]]
}
