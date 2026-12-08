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

@test "--json on a failing command prints one JSON document with the error" {
  create_scenario
  git switch --quiet develop

  run --separate-stderr gitflow finish --json

  [ "$status" -eq 1 ]
  [ "${#lines[@]}" -eq 1 ]
  [ "$(json_value "$output" schemaVersion)" = 1 ]
  [ "$(json_value "$output" command)" = '"finish"' ]
  [ "$(json_value "$output" ok)" = false ]
  [ "$(json_value "$output" exitCode)" = 1 ]
  [ "$(json_value "$output" result)" = '{}' ]
  [ "$(json_value "$output" warnings)" = '[]' ]
  [ "$(json_value "$output" error.message)" = "\"'finish' applies to release/X.Y.Z, hotfix/X.Y.Z and feat|bugfix|chore|docs/<name> branches (current: 'develop')\"" ]
  [ "$stderr" = "gitflow: error: 'finish' applies to release/X.Y.Z, hotfix/X.Y.Z and feat|bugfix|chore|docs/<name> branches (current: 'develop')" ]
}

@test "--json keeps the usage error exit code 2" {
  run --separate-stderr gitflow start --json

  [ "$status" -eq 2 ]
  [ "$(json_value "$output" command)" = '"start"' ]
  [ "$(json_value "$output" exitCode)" = 2 ]
  [ "$(json_value "$output" error.message)" = '"missing type; accepted types: feat, bugfix, chore, docs, release, hotfix"' ]
}

@test "--json is not passed on to the command arguments" {
  create_scenario

  run --separate-stderr gitflow finish extra --json

  [ "$status" -eq 2 ]
  [ "$(json_value "$output" error.message)" = '"usage: gitflow finish"' ]

  run --separate-stderr gitflow finish --json --json

  [ "$status" -eq 1 ]
  [ "${#lines[@]}" -eq 1 ]
  [[ "$(json_text "$output" error.message)" == "'finish' applies to "* ]]
}

@test "--json reports an error raised inside a command substitution" {
  create_scenario
  printf '1.0.0\n' >VERSION

  run --separate-stderr gitflow tag --json

  [ "$status" -eq 1 ]
  [ "${#lines[@]}" -eq 1 ]
  [ "$(json_value "$output" error.message)" = "\"'VERSION' not found on 'HEAD'\"" ]
  [ "$stderr" = "gitflow: error: 'VERSION' not found on 'HEAD'" ]
}

@test "--json reports the error printed by a version adapter" {
  create_scenario
  printf 'not-a-version\n' >VERSION
  git add VERSION
  git commit --quiet -m "chore: broken version"
  git push --quiet origin main

  run --separate-stderr gitflow tag --json

  [ "$status" -eq 1 ]
  [[ "$stderr" == "gitflow: error: "*"expected a plain X.Y.Z version, found 'not-a-version'" ]]
  [ "$(json_text "$output" error.message)" = "${stderr#gitflow: error: }" ]
}

@test "--help wins over --json and prints human help" {
  run --separate-stderr gitflow start --help
  local expected="$output"

  run --separate-stderr gitflow start --help --json
  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
  [ "$output" = "$expected" ]

  run --separate-stderr gitflow help start --json
  [ "$status" -eq 0 ]
  [ "$output" = "$expected" ]
}

@test "--version ignores --json" {
  run --separate-stderr gitflow --version --json

  [ "$status" -eq 0 ]
  [ "$output" = "$(cat "${GITFLOW_ROOT}/VERSION")" ]
}
