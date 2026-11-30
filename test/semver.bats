#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
}

semver_run() {
  # shellcheck disable=SC2016 # expanded by the inner shell
  run --separate-stderr "${GITFLOW_TEST_BASH:-bash}" -c '
    set -euo pipefail
    . "$GITFLOW_ROOT/lib/core.sh"
    . "$GITFLOW_ROOT/lib/semver.sh"
    "$@"
  ' _ "$@"
}

@test "semver_valid accepts plain X.Y.Z versions including zeros" {
  local version
  for version in 0.0.0 1.2.3 10.20.30 0.10.0 1.0.99; do
    semver_run semver_valid "$version"
    [ "$status" -eq 0 ]
    [ -z "$output" ]
    [ -z "$stderr" ]
  done
}

@test "semver_valid rejects malformed versions without output" {
  local version
  for version in "" v1.2.3 1.2 1 1.2.3.4 1.2.3-beta 1.2.3+1 "1.2. 3" " 1.2.3" "1.2.3 " \
    01.2.3 1.02.3 1.2.03 00.0.0 1..3 a.b.c -1.2.3 1.2.x; do
    semver_run semver_valid "$version"
    [ "$status" -eq 1 ]
    [ -z "$output" ]
    [ -z "$stderr" ]
  done
}

@test "semver_valid rejects a version with an embedded newline" {
  semver_run semver_valid $'1.2.3\n4.5.6'

  [ "$status" -eq 1 ]
  [ -z "$output" ]
}

@test "semver_cmp prints 0 for equal versions" {
  semver_run semver_cmp 1.2.3 1.2.3

  [ "$status" -eq 0 ]
  [ "$output" = "0" ]
  [ -z "$stderr" ]
}

@test "semver_cmp prints -1 and 1 depending on order" {
  semver_run semver_cmp 1.2.3 1.2.4
  [ "$status" -eq 0 ]
  [ "$output" = "-1" ]

  semver_run semver_cmp 2.0.0 1.99.99
  [ "$status" -eq 0 ]
  [ "$output" = "1" ]

  semver_run semver_cmp 1.3.0 1.2.9
  [ "$status" -eq 0 ]
  [ "$output" = "1" ]
}

@test "semver_cmp compares components numerically, not lexically" {
  semver_run semver_cmp 1.10.0 1.9.0
  [ "$status" -eq 0 ]
  [ "$output" = "1" ]

  semver_run semver_cmp 1.0.9 1.0.10
  [ "$status" -eq 0 ]
  [ "$output" = "-1" ]
}

@test "semver_cmp handles components that would be octal-invalid" {
  semver_run semver_cmp 1.8.0 1.9.0

  [ "$status" -eq 0 ]
  [ "$output" = "-1" ]
}

@test "semver_cmp dies naming the invalid value" {
  semver_run semver_cmp 1.2.3 1.08.0

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: invalid version '1.08.0' (expected X.Y.Z)" ]

  semver_run semver_cmp v1.0.0 1.0.0

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: invalid version 'v1.0.0' (expected X.Y.Z)" ]
}

@test "semver_max prints the highest version" {
  semver_run semver_max 1.9.0 1.10.0 0.20.0 1.2.3

  [ "$status" -eq 0 ]
  [ "$output" = "1.10.0" ]
  [ -z "$stderr" ]
}

@test "semver_max with a single argument prints it" {
  semver_run semver_max 3.0.1

  [ "$status" -eq 0 ]
  [ "$output" = "3.0.1" ]
}

@test "semver_max dies on an invalid argument" {
  semver_run semver_max 1.0.0 2.0.0-rc.1 1.5.0

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: invalid version '2.0.0-rc.1' (expected X.Y.Z)" ]
}

@test "semver_max without arguments is a usage error" {
  semver_run semver_max

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: semver_max requires at least one version" ]
}

@test "semver_bump minor resets patch" {
  semver_run semver_bump minor 1.4.2

  [ "$status" -eq 0 ]
  [ "$output" = "1.5.0" ]
  [ -z "$stderr" ]
}

@test "semver_bump major resets minor and patch" {
  semver_run semver_bump major 1.4.2

  [ "$status" -eq 0 ]
  [ "$output" = "2.0.0" ]
}

@test "semver_bump patch increments patch only" {
  semver_run semver_bump patch 1.4.2

  [ "$status" -eq 0 ]
  [ "$output" = "1.4.3" ]
}

@test "semver_bump carries past 9 without octal issues" {
  semver_run semver_bump minor 0.9.9

  [ "$status" -eq 0 ]
  [ "$output" = "0.10.0" ]
}

@test "semver_bump with an unknown kind is a usage error" {
  semver_run semver_bump micro 1.4.2

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: unknown bump kind 'micro' (expected major, minor or patch)" ]
}

@test "semver_bump dies on an invalid version" {
  semver_run semver_bump patch 1.4

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: invalid version '1.4' (expected X.Y.Z)" ]
}
