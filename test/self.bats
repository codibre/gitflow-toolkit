#!/usr/bin/env bats

# The toolkit releases itself with its own flow: whatever else lands at the
# repository root (the npm workspace's package.json), VERSION stays the
# toolkit's version file.

load helpers/common

setup() {
  common_setup
  export GH_STUB_LOG="${BATS_TEST_TMPDIR}/gh.log"
  STUB_BIN="${BATS_TEST_TMPDIR}/stub-bin"
  mkdir -p "$STUB_BIN"
  ln -s "${GITFLOW_ROOT}/test/helpers/gh-stub" "${STUB_BIN}/gh"
}

@test "status on the toolkit repository reads VERSION through the text adapter" {
  cd "$GITFLOW_ROOT"

  run --separate-stderr env PATH="${STUB_BIN}:${PATH}" \
    "${GITFLOW_TEST_BASH:-bash}" "${GITFLOW_ROOT}/bin/gitflow" status --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.version.adapter)" = '"text"' ]
  [ "$(json_value "$output" result.version.file)" = '"VERSION"' ]
  [ "$(json_text "$output" result.version.current)" = "$(cat "${GITFLOW_ROOT}/VERSION")" ]
}

@test "the toolkit repository pins its version adapter to text" {
  run grep -Ex 'version_adapter=text' "${GITFLOW_ROOT}/.gitflow-toolkit"

  [ "$status" -eq 0 ]
}
