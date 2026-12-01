#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
}

# Loads the config (optional file argument) and prints every GF_* value.
run_config_load() {
  run --separate-stderr "${GITFLOW_TEST_BASH:-bash}" -c '
    set -euo pipefail
    . "$GITFLOW_ROOT/lib/core.sh"
    . "$GITFLOW_ROOT/lib/config.sh"
    config_load "$@"
    printf "main=%s\n" "$GF_MAIN_BRANCH"
    printf "develop=%s\n" "$GF_DEVELOP_BRANCH"
    printf "remote=%s\n" "$GF_REMOTE"
    printf "tag_prefix=%s\n" "$GF_TAG_PREFIX"
    printf "adapter=%s\n" "$GF_VERSION_ADAPTER"
    printf "version_file=%s\n" "$GF_VERSION_FILE"
  ' _ "$@"
}

# Writes stdin verbatim to .gitflow-toolkit in the test temp dir.
write_config() {
  CONFIG_FILE="${BATS_TEST_TMPDIR}/.gitflow-toolkit"
  cat >"${CONFIG_FILE}"
}

DEFAULTS="main=main
develop=develop
remote=origin
tag_prefix=v
adapter=auto
version_file="

@test "defaults apply outside a git repo when no file is given" {
  cd "${BATS_TEST_TMPDIR}"

  run_config_load

  [ "$status" -eq 0 ]
  [ "$output" = "$DEFAULTS" ]
  [ -z "$stderr" ]
}

@test "defaults apply in a repo without .gitflow-toolkit" {
  create_scenario

  run_config_load

  [ "$status" -eq 0 ]
  [ "$output" = "$DEFAULTS" ]
  [ -z "$stderr" ]
}

@test "reads .gitflow-toolkit from the repo root when run in a subdirectory" {
  create_scenario
  printf 'main_branch=master\n' >.gitflow-toolkit
  mkdir -p sub/dir
  cd sub/dir

  run_config_load

  [ "$status" -eq 0 ]
  [[ "$output" == "main=master"$'\n'"develop=develop"* ]]
}

@test "reads every key from an explicit file" {
  write_config <<'EOF'
main_branch=master
develop_branch=dev
remote=upstream
tag_prefix=release/
version_adapter=python
version_file=pkg/pyproject.toml
EOF

  run_config_load "${CONFIG_FILE}"

  [ "$status" -eq 0 ]
  [ "$output" = "main=master
develop=dev
remote=upstream
tag_prefix=release/
adapter=python
version_file=pkg/pyproject.toml" ]
  [ -z "$stderr" ]
}

@test "ignores blank lines, comments and trailing comments and trims whitespace" {
  write_config <<'EOF'
# full line comment

    # indented comment
  main_branch   =   master    # trailing comment
	remote=upstream	# tab before comment
version_adapter = text
EOF

  run_config_load "${CONFIG_FILE}"

  [ "$status" -eq 0 ]
  [ "$output" = "main=master
develop=develop
remote=upstream
tag_prefix=v
adapter=text
version_file=" ]
}

@test "handles CRLF line endings" {
  printf 'main_branch=master\r\n# comment\r\n\r\nremote=upstream\r\n' >"${BATS_TEST_TMPDIR}/.gitflow-toolkit"

  run_config_load "${BATS_TEST_TMPDIR}/.gitflow-toolkit"

  [ "$status" -eq 0 ]
  [[ "$output" == "main=master"$'\n'"develop=develop"$'\n'"remote=upstream"$'\n'* ]]
}

@test "reads the last line when it has no trailing newline" {
  printf 'main_branch=master\ndevelop_branch=dev' >"${BATS_TEST_TMPDIR}/.gitflow-toolkit"

  run_config_load "${BATS_TEST_TMPDIR}/.gitflow-toolkit"

  [ "$status" -eq 0 ]
  [[ "$output" == "main=master"$'\n'"develop=dev"$'\n'* ]]
}

@test "an explicitly empty tag_prefix is allowed" {
  write_config <<'EOF'
tag_prefix=
EOF

  run_config_load "${CONFIG_FILE}"

  [ "$status" -eq 0 ]
  [[ "$output" == *$'\n'"tag_prefix="$'\n'* ]]
}

@test "values are stored literally and never executed" {
  cd "${BATS_TEST_TMPDIR}"
  write_config <<'EOF'
version_file=$(touch x)
EOF

  run_config_load "${CONFIG_FILE}"

  [ ! -e "${BATS_TEST_TMPDIR}/x" ]
  [ "$status" -eq 0 ]
  [[ "$output" == *$'\n'"version_file=\$(touch x)" ]]
  [ -z "$stderr" ]
}

@test "an invalid value with a command substitution is rejected without running it" {
  cd "${BATS_TEST_TMPDIR}"
  write_config <<'EOF'
main_branch=`touch x`
EOF

  run_config_load "${CONFIG_FILE}"

  [ ! -e "${BATS_TEST_TMPDIR}/x" ]
  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${CONFIG_FILE}:1: invalid main_branch '\`touch x\`': not a valid branch name" ]
}

@test "unknown key fails naming file and line" {
  write_config <<'EOF'
main_branch=master

foo=bar
EOF

  run_config_load "${CONFIG_FILE}"

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: ${CONFIG_FILE}:3: unknown key 'foo'" ]
}

@test "line without '=' fails naming the line" {
  write_config <<'EOF'
# header
main_branch master
EOF

  run_config_load "${CONFIG_FILE}"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${CONFIG_FILE}:2: malformed line, expected key=value" ]
}

@test "line with an empty key fails naming the line" {
  write_config <<'EOF'
=master
EOF

  run_config_load "${CONFIG_FILE}"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${CONFIG_FILE}:1: malformed line, expected key=value" ]
}

@test "empty value fails naming key and line" {
  write_config <<'EOF'
remote=   # nothing here
EOF

  run_config_load "${CONFIG_FILE}"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${CONFIG_FILE}:1: empty value for 'remote'" ]
}

@test "invalid branch name fails naming the line" {
  write_config <<'EOF'
develop_branch=dev
main_branch=bad..name
EOF

  run_config_load "${CONFIG_FILE}"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${CONFIG_FILE}:2: invalid main_branch 'bad..name': not a valid branch name" ]
}

@test "branch shorthand like @{-1} is rejected even inside a repo" {
  create_scenario
  git checkout --quiet develop
  git checkout --quiet main
  printf 'develop_branch=@{-1}\n' >.gitflow-toolkit

  run_config_load

  [ "$status" -eq 1 ]
  # git reports the physical path (macOS: /var is a symlink to /private/var).
  local root
  root="$(git rev-parse --show-toplevel)"
  [ "$stderr" = "gitflow: error: ${root}/.gitflow-toolkit:1: invalid develop_branch '@{-1}': not a valid branch name" ]
}

@test "invalid remote fails naming the line" {
  write_config <<'EOF'
remote=up stream
EOF

  run_config_load "${CONFIG_FILE}"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${CONFIG_FILE}:1: invalid remote 'up stream': allowed characters are A-Z a-z 0-9 . _ -" ]
}

@test "invalid tag_prefix fails naming the line" {
  write_config <<'EOF'
tag_prefix=v;
EOF

  run_config_load "${CONFIG_FILE}"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${CONFIG_FILE}:1: invalid tag_prefix 'v;': allowed characters are A-Z a-z 0-9 . _ / -" ]
}

@test "unknown version_adapter fails naming the line" {
  write_config <<'EOF'
version_adapter=ruby
EOF

  run_config_load "${CONFIG_FILE}"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${CONFIG_FILE}:1: invalid version_adapter 'ruby': expected auto, node, python or text" ]
}

@test "absolute version_file fails naming the line" {
  write_config <<'EOF'
version_file=/etc/passwd
EOF

  run_config_load "${CONFIG_FILE}"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${CONFIG_FILE}:1: invalid version_file '/etc/passwd': must be a relative path without '..'" ]
}

@test "version_file with a '..' segment fails naming the line" {
  write_config <<'EOF'
version_file=pkg/../../VERSION
EOF

  run_config_load "${CONFIG_FILE}"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${CONFIG_FILE}:1: invalid version_file 'pkg/../../VERSION': must be a relative path without '..'" ]
}

@test "version_file may contain dots that are not a '..' segment" {
  write_config <<'EOF'
version_file=..pkg/a..b/VERSION
EOF

  run_config_load "${CONFIG_FILE}"

  [ "$status" -eq 0 ]
  [[ "$output" == *$'\n'"version_file=..pkg/a..b/VERSION" ]]
}

@test "main and develop branches must differ" {
  write_config <<'EOF'
main_branch=trunk
develop_branch=trunk
EOF

  run_config_load "${CONFIG_FILE}"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${CONFIG_FILE}: main_branch and develop_branch must differ (both 'trunk')" ]
}

@test "a missing explicit file fails" {
  run_config_load "${BATS_TEST_TMPDIR}/nope"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: config file not found: ${BATS_TEST_TMPDIR}/nope" ]
}
