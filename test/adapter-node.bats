#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  FIXTURES="${GITFLOW_ROOT}/test/fixtures/node"
}

node_adapter() {
  "${GITFLOW_TEST_BASH:-bash}" "${GITFLOW_ROOT}/adapters/node" "$@"
}

# Copies a fixture case's input dir into the test tmpdir and cds into it.
use_case() {
  WORK="${BATS_TEST_TMPDIR}/$1"
  cp -R "${FIXTURES}/$1/input" "${WORK}"
  cd "${WORK}" || return 1
}

assert_matches_expected() {
  cmp "${WORK}/$2" "${FIXTURES}/$1/expected/$2"
}

# Builds a bin dir with bash and the basic tools the shim needs, but no node.
path_without_node() {
  local bin="${BATS_TEST_TMPDIR}/nonode-bin" tool
  mkdir -p "${bin}"
  for tool in bash dirname env; do
    ln -s "$(command -v "${tool}")" "${bin}/${tool}"
  done
  printf '%s' "${bin}"
}

@test "get prints the top-level version" {
  run --separate-stderr node_adapter get "${FIXTURES}/two-space/input/package.json"

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.3" ]
  [ -z "$stderr" ]
}

@test "get works from any working directory" {
  cd "${BATS_TEST_TMPDIR}"

  run --separate-stderr node_adapter get "${FIXTURES}/tabs/input/package.json"

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.3" ]
}

@test "set keeps 2-space file byte-for-byte and leaves nested version keys untouched" {
  use_case two-space

  run --separate-stderr node_adapter set package.json 2.0.0

  [ "$status" -eq 0 ]
  [ "$output" = "package.json" ]
  [ -z "$stderr" ]
  assert_matches_expected two-space package.json
}

@test "set keeps tab indentation" {
  use_case tabs

  run --separate-stderr node_adapter set package.json 2.0.0

  [ "$status" -eq 0 ]
  assert_matches_expected tabs package.json
}

@test "set keeps CRLF line endings" {
  use_case crlf

  run --separate-stderr node_adapter set package.json 2.0.0

  [ "$status" -eq 0 ]
  assert_matches_expected crlf package.json
}

@test "set keeps the absence of a final newline" {
  use_case no-final-newline

  run --separate-stderr node_adapter set package.json 2.0.0

  [ "$status" -eq 0 ]
  assert_matches_expected no-final-newline package.json
}

@test "set updates lock file v2 root and packages[\"\"] versions only" {
  use_case lock-v2

  run --separate-stderr node_adapter set package.json 2.0.0

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf 'package.json\npackage-lock.json')" ]
  assert_matches_expected lock-v2 package.json
  assert_matches_expected lock-v2 package-lock.json
}

@test "set updates v1-style lock file top-level version only" {
  use_case lock-v1

  run --separate-stderr node_adapter set package.json 2.0.0

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf 'package.json\npackage-lock.json')" ]
  assert_matches_expected lock-v1 package.json
  assert_matches_expected lock-v1 package-lock.json
}

@test "set prints lock path joined with the directory given" {
  use_case lock-v2
  cd "${BATS_TEST_TMPDIR}"

  run --separate-stderr node_adapter set lock-v2/package.json 2.0.0

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf 'lock-v2/package.json\nlock-v2/package-lock.json')" ]
}

@test "get rejects a pre-release version showing the value" {
  run --separate-stderr node_adapter get "${FIXTURES}/invalid/prerelease.json"

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: version in ${FIXTURES}/invalid/prerelease.json is not a plain X.Y.Z: 1.2.3-beta.1" ]
}

@test "get rejects a version with leading zeros" {
  run --separate-stderr node_adapter get "${FIXTURES}/invalid/leading-zero.json"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: version in ${FIXTURES}/invalid/leading-zero.json is not a plain X.Y.Z: 01.2.3" ]
}

@test "get rejects a non-string version" {
  run --separate-stderr node_adapter get "${FIXTURES}/invalid/non-string.json"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: version in ${FIXTURES}/invalid/non-string.json is not a plain X.Y.Z: 1" ]
}

@test "get fails when there is no top-level version" {
  run --separate-stderr node_adapter get "${FIXTURES}/invalid/no-version.json"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: no top-level \"version\" in ${FIXTURES}/invalid/no-version.json" ]
}

@test "get fails on invalid JSON" {
  run --separate-stderr node_adapter get "${FIXTURES}/invalid/broken.json"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: invalid JSON in ${FIXTURES}/invalid/broken.json" ]
}

@test "get fails on a missing file" {
  run --separate-stderr node_adapter get "${BATS_TEST_TMPDIR}/missing.json"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: file not found: ${BATS_TEST_TMPDIR}/missing.json" ]
}

@test "set rejects an invalid new version and leaves the file untouched" {
  use_case lock-v2

  run --separate-stderr node_adapter set package.json 2.0.0-rc.1

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: invalid version '2.0.0-rc.1' (expected X.Y.Z)" ]
  cmp package.json "${FIXTURES}/lock-v2/input/package.json"
  cmp package-lock.json "${FIXTURES}/lock-v2/input/package-lock.json"
}

@test "set refuses to write when the current version is not plain semver" {
  cp "${FIXTURES}/invalid/prerelease.json" "${BATS_TEST_TMPDIR}/package.json"

  run --separate-stderr node_adapter set "${BATS_TEST_TMPDIR}/package.json" 2.0.0

  [ "$status" -eq 1 ]
  [[ "$stderr" == *"is not a plain X.Y.Z: 1.2.3-beta.1" ]]
  cmp "${BATS_TEST_TMPDIR}/package.json" "${FIXTURES}/invalid/prerelease.json"
}

@test "set leaves package.json untouched when the lock file is invalid" {
  use_case lock-v2
  printf '{ broken' >package-lock.json

  run --separate-stderr node_adapter set package.json 2.0.0

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: invalid JSON in package-lock.json" ]
  cmp package.json "${FIXTURES}/lock-v2/input/package.json"
}

@test "wrong arguments exit 2 with usage" {
  run --separate-stderr node_adapter frobnicate

  [ "$status" -eq 2 ]
  [ "$stderr" = "gitflow: error: usage: node get <package.json> | node set <package.json> <X.Y.Z>" ]

  run --separate-stderr node_adapter set package.json

  [ "$status" -eq 2 ]
}

@test "missing node exits 1 naming the runtime" {
  local bash_bin
  bash_bin="$(command -v "${GITFLOW_TEST_BASH:-bash}")"

  run --separate-stderr env PATH="$(path_without_node)" "${bash_bin}" \
    "${GITFLOW_ROOT}/adapters/node" get "${FIXTURES}/tabs/input/package.json"

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: 'node' is required for the node version adapter" ]
}
