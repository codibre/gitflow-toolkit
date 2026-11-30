#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  FIXTURES="${GITFLOW_ROOT}/test/fixtures/text"
}

text_adapter() {
  "${GITFLOW_TEST_BASH:-bash}" "${GITFLOW_ROOT}/adapters/text" "$@"
}

copy_fixture() {
  cp "${FIXTURES}/$1" "${BATS_TEST_TMPDIR}/VERSION"
  printf '%s\n' "${BATS_TEST_TMPDIR}/VERSION"
}

@test "get reads a version ending with LF" {
  run --separate-stderr text_adapter get "${FIXTURES}/lf.txt"

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.3" ]
  [ -z "$stderr" ]
}

@test "get reads a version ending with CRLF" {
  run --separate-stderr text_adapter get "${FIXTURES}/crlf.txt"

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.3" ]
  [ -z "$stderr" ]
}

@test "get reads a version without a final newline" {
  run --separate-stderr text_adapter get "${FIXTURES}/no-newline.txt"

  [ "$status" -eq 0 ]
  [ "$output" = "1.2.3" ]
  [ -z "$stderr" ]
}

@test "get prints the version followed by a single newline" {
  text_adapter get "${FIXTURES}/crlf.txt" >"${BATS_TEST_TMPDIR}/out"

  printf '1.2.3\n' >"${BATS_TEST_TMPDIR}/expected"
  cmp "${BATS_TEST_TMPDIR}/expected" "${BATS_TEST_TMPDIR}/out"
}

@test "set keeps the LF ending" {
  file="$(copy_fixture lf.txt)"

  run --separate-stderr text_adapter set "$file" 2.0.0

  [ "$status" -eq 0 ]
  [ "$output" = "$file" ]
  [ -z "$stderr" ]
  cmp "${FIXTURES}/lf.expected" "$file"
}

@test "set keeps the CRLF ending" {
  file="$(copy_fixture crlf.txt)"

  run --separate-stderr text_adapter set "$file" 2.0.0

  [ "$status" -eq 0 ]
  [ "$output" = "$file" ]
  [ -z "$stderr" ]
  cmp "${FIXTURES}/crlf.expected" "$file"
}

@test "set keeps the absence of a final newline" {
  file="$(copy_fixture no-newline.txt)"

  run --separate-stderr text_adapter set "$file" 2.0.0

  [ "$status" -eq 0 ]
  [ "$output" = "$file" ]
  [ -z "$stderr" ]
  cmp "${FIXTURES}/no-newline.expected" "$file"
}

@test "get rejects content that is not a single plain X.Y.Z" {
  for case in \
    "extra-line.txt|1.2.3\\n" \
    "two-versions.txt|1.2.3\\n4.5.6" \
    "v-prefix.txt|v1.2.3" \
    "pre-release.txt|1.2.3-rc.1" \
    "leading-zero.txt|01.2.3" \
    "leading-space.txt| 1.2.3" \
    "trailing-space.txt|1.2.3 " \
    "bare-cr.txt|1.2.3\\r" \
    "empty.txt|"; do
    fixture="${case%%|*}"
    found="${case#*|}"

    run --separate-stderr text_adapter get "${FIXTURES}/${fixture}"

    [ "$status" -eq 1 ] || { echo "status ${status} for ${fixture}"; return 1; }
    [ -z "$output" ] || { echo "stdout for ${fixture}: ${output}"; return 1; }
    expected="gitflow: error: ${FIXTURES}/${fixture}: expected a plain X.Y.Z version, found '${found}'"
    [ "$stderr" = "$expected" ] || { echo "stderr for ${fixture}: ${stderr}"; return 1; }
  done
}

@test "get fails on a missing file" {
  run --separate-stderr text_adapter get "${BATS_TEST_TMPDIR}/missing"

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: ${BATS_TEST_TMPDIR}/missing: version file not found" ]
}

@test "set refuses to rewrite a file with invalid content" {
  file="$(copy_fixture extra-line.txt)"

  run --separate-stderr text_adapter set "$file" 2.0.0

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: ${file}: expected a plain X.Y.Z version, found '1.2.3\\n'" ]
  cmp "${FIXTURES}/extra-line.txt" "$file"
}

@test "set rejects a new version that is not a plain X.Y.Z" {
  file="$(copy_fixture lf.txt)"

  for bad in v2.0.0 2.0.0-rc.1 02.0.0 2.0 ""; do
    run --separate-stderr text_adapter set "$file" "$bad"

    [ "$status" -eq 1 ] || { echo "status ${status} for '${bad}'"; return 1; }
    [ -z "$output" ]
    [ "$stderr" = "gitflow: error: invalid version '${bad}' (expected X.Y.Z)" ] || { echo "stderr: ${stderr}"; return 1; }
  done
  cmp "${FIXTURES}/lf.txt" "$file"
}

@test "set fails on a missing file" {
  run --separate-stderr text_adapter set "${BATS_TEST_TMPDIR}/missing" 2.0.0

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: ${BATS_TEST_TMPDIR}/missing: version file not found" ]
  [ ! -e "${BATS_TEST_TMPDIR}/missing" ]
}

@test "wrong arguments exit 2 with usage on stderr" {
  for args in "" "get" "get a b" "set a" "set a 1.0.0 extra" "frobnicate a"; do
    # shellcheck disable=SC2086
    run --separate-stderr text_adapter $args

    [ "$status" -eq 2 ] || { echo "status ${status} for '${args}'"; return 1; }
    [ -z "$output" ]
    [[ "$stderr" == *"usage: text get <file> | text set <file> <X.Y.Z>"* ]] || { echo "stderr: ${stderr}"; return 1; }
  done
}
