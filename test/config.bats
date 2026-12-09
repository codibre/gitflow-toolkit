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

# Loads the config and prints the worktree keys.
run_config_worktree() {
  run --separate-stderr "${GITFLOW_TEST_BASH:-bash}" -c '
    set -euo pipefail
    . "$GITFLOW_ROOT/lib/core.sh"
    . "$GITFLOW_ROOT/lib/config.sh"
    config_load "$@"
    printf "worktree_root=%s\n" "$GF_WORKTREE_ROOT"
    printf "worktree_path=%s\n" "$GF_WORKTREE_PATH"
  ' _ "$@"
}

@test "worktree keys default to the layout root and {type}/{name}" {
  cd "${BATS_TEST_TMPDIR}"

  run_config_worktree

  [ "$status" -eq 0 ]
  [ "$output" = "worktree_root=
worktree_path={type}/{name}" ]
}

@test "worktree keys are read from the file" {
  write_config <<'EOF'
worktree_root=trees
worktree_path=wt/{branch}
EOF

  run_config_worktree "${CONFIG_FILE}"

  [ "$status" -eq 0 ]
  [ "$output" = "worktree_root=trees
worktree_path=wt/{branch}" ]
}

@test "worktree_root must be relative without '..'" {
  local value
  for value in /abs/trees ../trees a/../b ..; do
    printf 'worktree_root=%s\n' "$value" >"${BATS_TEST_TMPDIR}/.gitflow-toolkit"
    run_config_worktree "${BATS_TEST_TMPDIR}/.gitflow-toolkit"
    [ "$status" -eq 1 ]
    [ "$stderr" = "gitflow: error: ${BATS_TEST_TMPDIR}/.gitflow-toolkit:1: invalid worktree_root '${value}': must be a relative path without '..'" ]
  done
}

@test "worktree_path must be relative without '..'" {
  write_config <<'EOF'
worktree_path=../{name}
EOF

  run_config_worktree "${CONFIG_FILE}"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${CONFIG_FILE}:1: invalid worktree_path '../{name}': must be a relative path without '..'" ]
}

@test "worktree_path must contain {name} or {branch}" {
  write_config <<'EOF'
worktree_path=trees/{type}
EOF

  run_config_worktree "${CONFIG_FILE}"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${CONFIG_FILE}:1: invalid worktree_path 'trees/{type}': must contain {name} or {branch}" ]
}

@test "worktree_path rejects unknown placeholders" {
  write_config <<'EOF'
worktree_path={type}/{user}/{name}
EOF

  run_config_worktree "${CONFIG_FILE}"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${CONFIG_FILE}:1: invalid worktree_path '{type}/{user}/{name}': unknown placeholder '{user}'; known: {type}, {name}, {branch}" ]
}

# Runs config_load_ref against the git directory $1 and prints some values.
run_config_load_ref() {
  run --separate-stderr "${GITFLOW_TEST_BASH:-bash}" -c '
    set -euo pipefail
    . "$GITFLOW_ROOT/lib/core.sh"
    . "$GITFLOW_ROOT/lib/config.sh"
    config_load_ref "$1"
    printf "main=%s\n" "$GF_MAIN_BRANCH"
    printf "worktree_path=%s\n" "$GF_WORKTREE_PATH"
  ' _ "$@"
}

# Commits .gitflow-toolkit with the content of stdin on develop and pushes
# it; local develop then goes back to its previous commit.
push_develop_config() {
  git switch --quiet develop
  cat >.gitflow-toolkit
  git add .gitflow-toolkit
  git commit --quiet -m "chore: config"
  git push --quiet origin develop
  git reset --quiet --hard HEAD~1
}

@test "config_load_ref reads .gitflow-toolkit from the remote develop branch" {
  create_scenario
  printf 'main_branch=trunk\nworktree_path=wt/{name}\n' | push_develop_config

  run_config_load_ref "$(git rev-parse --absolute-git-dir)"

  [ "$status" -eq 0 ]
  [ "$output" = "main=trunk
worktree_path=wt/{name}" ]
  [ -z "$stderr" ]
}

@test "config_load_ref falls back to the local develop branch" {
  create_scenario
  git switch --quiet develop
  printf 'worktree_path=local/{name}\n' >.gitflow-toolkit
  git add .gitflow-toolkit
  git commit --quiet -m "chore: config"
  git update-ref -d refs/remotes/origin/develop

  run_config_load_ref "$(git rev-parse --absolute-git-dir)"

  [ "$status" -eq 0 ]
  [ "$output" = "main=main
worktree_path=local/{name}" ]
}

@test "config_load_ref names the blob in errors" {
  create_scenario
  printf '# c\nfoo=bar\n' | push_develop_config

  run_config_load_ref "$(git rev-parse --absolute-git-dir)"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: origin/develop:.gitflow-toolkit:2: unknown key 'foo'" ]
}

@test "config_load_ref keeps the defaults when develop has no config" {
  create_scenario

  run_config_load_ref "$(git rev-parse --absolute-git-dir)"

  [ "$status" -eq 0 ]
  [ "$output" = "main=main
worktree_path={type}/{name}" ]
  [ -z "$stderr" ]
}

@test "config_load_ref warns and keeps the defaults without a develop branch" {
  create_scenario
  git update-ref -d refs/remotes/origin/develop
  git branch --quiet -D develop

  run_config_load_ref "$(git rev-parse --absolute-git-dir)"

  [ "$status" -eq 0 ]
  [ "$output" = "main=main
worktree_path={type}/{name}" ]
  [ "$stderr" = "gitflow: warning: no develop branch found to read .gitflow-toolkit from; using the defaults" ]
}

# Loads the config and prints the worktree bootstrap keys.
run_config_bootstrap() {
  run --separate-stderr "${GITFLOW_TEST_BASH:-bash}" -c '
    set -euo pipefail
    . "$GITFLOW_ROOT/lib/core.sh"
    . "$GITFLOW_ROOT/lib/config.sh"
    config_load "$@"
    printf "submodules=%s\n" "$GF_WORKTREE_SUBMODULES"
    printf "post_create=%s\n" "$GF_WORKTREE_POST_CREATE"
  ' _ "$@"
}

@test "worktree bootstrap keys default to auto and no hook" {
  cd "${BATS_TEST_TMPDIR}"

  run_config_bootstrap

  [ "$status" -eq 0 ]
  [ "$output" = "submodules=auto
post_create=" ]
}

@test "worktree bootstrap keys are read and validated" {
  printf 'worktree_submodules=never\nworktree_post_create=scripts/bootstrap\n' >"${BATS_TEST_TMPDIR}/.gitflow-toolkit"
  run_config_bootstrap "${BATS_TEST_TMPDIR}/.gitflow-toolkit"
  [ "$status" -eq 0 ]
  [ "$output" = "submodules=never
post_create=scripts/bootstrap" ]

  printf 'worktree_submodules=sometimes\n' >"${BATS_TEST_TMPDIR}/.gitflow-toolkit"
  run_config_bootstrap "${BATS_TEST_TMPDIR}/.gitflow-toolkit"
  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${BATS_TEST_TMPDIR}/.gitflow-toolkit:1: invalid worktree_submodules 'sometimes': expected auto, always or never" ]

  printf 'worktree_post_create=../evil\n' >"${BATS_TEST_TMPDIR}/.gitflow-toolkit"
  run_config_bootstrap "${BATS_TEST_TMPDIR}/.gitflow-toolkit"
  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: ${BATS_TEST_TMPDIR}/.gitflow-toolkit:1: invalid worktree_post_create '../evil': must be a relative path without '..'" ]
}
