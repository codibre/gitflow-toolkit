#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  FIXTURES="${GITFLOW_ROOT}/test/fixtures/python"
}

adapter() {
  python3 "${GITFLOW_ROOT}/adapters/python" "$@"
}

copy_fixture() {
  cp "${FIXTURES}/$1.toml" "${BATS_TEST_TMPDIR}/pyproject.toml"
  printf '%s\n' "${BATS_TEST_TMPDIR}/pyproject.toml"
}

to_crlf() {
  awk '{ printf "%s\r\n", $0 }' "$1"
}

assert_set_matches() {
  local file
  file="$(copy_fixture "$1")"

  run --separate-stderr adapter set "${file}" 1.3.0

  [ "$status" -eq 0 ]
  [ "$output" = "${file}" ]
  [ -z "$stderr" ]
  cmp "${file}" "${FIXTURES}/$1.expected.toml"
}

@test "get reads [project].version" {
  run --separate-stderr adapter get "${FIXTURES}/pep621.toml"

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.0" ]
  [ -z "$stderr" ]
}

@test "get reads [tool.poetry].version" {
  run --separate-stderr adapter get "${FIXTURES}/poetry.toml"

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.0" ]
}

@test "get accepts both tables when they are equal" {
  run --separate-stderr adapter get "${FIXTURES}/both.toml"

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.0" ]
}

@test "get ignores version keys in other tables" {
  run --separate-stderr adapter get "${FIXTURES}/other-table.toml"

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.0" ]
}

@test "get fails when both tables differ, naming both values" {
  run --separate-stderr adapter get "${FIXTURES}/both-differ.toml"

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: [project].version (1.2.0) and [tool.poetry].version (1.1.0) differ in ${FIXTURES}/both-differ.toml" ]
}

@test "get fails on a dynamic version" {
  run --separate-stderr adapter get "${FIXTURES}/dynamic.toml"

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: dynamic versions are not supported in ${FIXTURES}/dynamic.toml (set a literal [project].version)" ]
}

@test "get fails on a non-semver version, showing the value" {
  run --separate-stderr adapter get "${FIXTURES}/non-semver.toml"

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: version '1.2.0rc1' in ${FIXTURES}/non-semver.toml is not a plain X.Y.Z" ]
}

@test "get fails when no version is declared" {
  run --separate-stderr adapter get "${FIXTURES}/no-version.toml"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: no [project].version or [tool.poetry].version in ${FIXTURES}/no-version.toml" ]
}

@test "get fails on a missing file" {
  run --separate-stderr adapter get "${BATS_TEST_TMPDIR}/missing.toml"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: cannot read ${BATS_TEST_TMPDIR}/missing.toml" ]
}

@test "get fails on invalid TOML" {
  printf '[project\nversion = "1.2.0"\n' >"${BATS_TEST_TMPDIR}/pyproject.toml"

  run --separate-stderr adapter get "${BATS_TEST_TMPDIR}/pyproject.toml"

  [ "$status" -eq 1 ]
  [[ "$stderr" == "gitflow: error: invalid TOML in ${BATS_TEST_TMPDIR}/pyproject.toml: "* ]]
}

@test "set rewrites a PEP 621 version byte-for-byte" {
  assert_set_matches pep621
}

@test "set rewrites a Poetry version byte-for-byte" {
  assert_set_matches poetry
}

@test "set rewrites both tables when they are equal" {
  assert_set_matches both
}

@test "set keeps single quotes" {
  assert_set_matches single-quotes
}

@test "set keeps key spacing and the inline comment" {
  assert_set_matches inline-comment
}

@test "set leaves version keys in other tables untouched" {
  assert_set_matches other-table
}

@test "set keeps a missing final newline" {
  assert_set_matches no-final-newline
}

@test "set preserves CRLF line endings" {
  local file="${BATS_TEST_TMPDIR}/pyproject.toml"
  to_crlf "${FIXTURES}/pep621.toml" >"${file}"
  to_crlf "${FIXTURES}/pep621.expected.toml" >"${BATS_TEST_TMPDIR}/expected.toml"

  run --separate-stderr adapter set "${file}" 1.3.0

  [ "$status" -eq 0 ]
  [ "$output" = "${file}" ]
  cmp "${file}" "${BATS_TEST_TMPDIR}/expected.toml"

  run --separate-stderr adapter get "${file}"
  [ "$output" = "1.3.0" ]
}

@test "set fails when both tables differ and leaves the file unchanged" {
  local file
  file="$(copy_fixture both-differ)"

  run --separate-stderr adapter set "${file}" 1.3.0

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: [project].version (1.2.0) and [tool.poetry].version (1.1.0) differ in ${file}" ]
  cmp "${file}" "${FIXTURES}/both-differ.toml"
}

@test "set fails on a dynamic version and leaves the file unchanged" {
  local file
  file="$(copy_fixture dynamic)"

  run --separate-stderr adapter set "${file}" 1.3.0

  [ "$status" -eq 1 ]
  [[ "$stderr" == "gitflow: error: dynamic versions are not supported in ${file}"* ]]
  cmp "${file}" "${FIXTURES}/dynamic.toml"
}

@test "set fails when the version line cannot be located" {
  printf 'project.name = "sample"\nproject.version = "1.2.0"\n' >"${BATS_TEST_TMPDIR}/pyproject.toml"
  cp "${BATS_TEST_TMPDIR}/pyproject.toml" "${BATS_TEST_TMPDIR}/original.toml"

  run --separate-stderr adapter set "${BATS_TEST_TMPDIR}/pyproject.toml" 1.3.0

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: could not locate a version = \"...\" line under [project] in ${BATS_TEST_TMPDIR}/pyproject.toml" ]
  cmp "${BATS_TEST_TMPDIR}/pyproject.toml" "${BATS_TEST_TMPDIR}/original.toml"
}

@test "set rejects a non-semver new version with a usage error" {
  local file
  file="$(copy_fixture pep621)"

  run --separate-stderr adapter set "${file}" 1.3
  [ "$status" -eq 2 ]
  [ "$stderr" = "gitflow: error: new version '1.3' is not a plain X.Y.Z" ]

  run --separate-stderr adapter set "${file}" 01.3.0
  [ "$status" -eq 2 ]

  run --separate-stderr adapter set "${file}" 1.3.0-rc.1
  [ "$status" -eq 2 ]
  cmp "${file}" "${FIXTURES}/pep621.toml"
}

@test "wrong arguments exit 2 with usage on stderr" {
  run --separate-stderr adapter
  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [[ "$stderr" == "gitflow: error: usage: python get <pyproject.toml> | set <pyproject.toml> <X.Y.Z>"* ]]

  run --separate-stderr adapter get
  [ "$status" -eq 2 ]

  run --separate-stderr adapter set "${FIXTURES}/pep621.toml"
  [ "$status" -eq 2 ]

  run --separate-stderr adapter bump "${FIXTURES}/pep621.toml"
  [ "$status" -eq 2 ]
}

@test "runs directly through its shebang" {
  [ -x "${GITFLOW_ROOT}/adapters/python" ]

  run --separate-stderr "${GITFLOW_ROOT}/adapters/python" get "${FIXTURES}/poetry.toml"

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.0" ]
}

@test "version check rejects python older than 3.11" {
  run --separate-stderr python3 -B -c '
import sys
import importlib.util
from importlib.machinery import SourceFileLoader
loader = SourceFileLoader("gitflow_python_adapter", sys.argv[1])
adapter = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
loader.exec_module(adapter)
adapter.require_python((3, 10, 12, "final", 0))
' "${GITFLOW_ROOT}/adapters/python"

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: python 3.11+ is required for the python version adapter" ]
}

@test "version check accepts python 3.11" {
  run --separate-stderr python3 -B -c '
import sys
import importlib.util
from importlib.machinery import SourceFileLoader
loader = SourceFileLoader("gitflow_python_adapter", sys.argv[1])
adapter = importlib.util.module_from_spec(importlib.util.spec_from_loader(loader.name, loader))
loader.exec_module(adapter)
adapter.require_python((3, 11, 0, "final", 0))
print("ok")
' "${GITFLOW_ROOT}/adapters/python"

  [ "$status" -eq 0 ]
  [ "$output" = "ok" ]
  [ -z "$stderr" ]
}
