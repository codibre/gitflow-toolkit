#!/usr/bin/env bats

# scripts/github-release.sh: the GitHub Release step of the release workflow
# (.github/workflows/release.yml), against the gh stub.

load helpers/common

SCRIPT="${GITFLOW_ROOT}/scripts/github-release.sh"
WORKFLOW="${GITFLOW_ROOT}/.github/workflows/release.yml"

setup() {
  common_setup
  create_scenario
  export GH_STUB_LOG="${BATS_TEST_TMPDIR}/gh.log"
  : >"$GH_STUB_LOG"
  STUB_BIN="${BATS_TEST_TMPDIR}/stub-bin"
  mkdir -p "$STUB_BIN"
  ln -s "${GITFLOW_ROOT}/test/helpers/gh-stub" "${STUB_BIN}/gh"
  export GH_STUB_RELEASES=""
}

# Commits VERSION with <version> on main and tags it v<version>.
release_version() {
  printf '%s\n' "$1" >VERSION
  git add VERSION
  git commit --quiet -m "chore(release): bump version to $1"
  git tag -a "v$1" -m "Release $1"
}

# Runs the script with the gh stub first on PATH.
run_script() {
  local test_bash
  test_bash="$(command -v "${GITFLOW_TEST_BASH:-bash}")"
  run --separate-stderr env PATH="${STUB_BIN}:${PATH}" "$test_bash" "$SCRIPT" "$@"
}

# Prints the logged `gh release create` calls, one per line.
create_calls() {
  grep $'^release\tcreate\t' "$GH_STUB_LOG" || true
}

@test "the tagged version gets a release with generated notes, marked latest" {
  release_version 1.1.0
  release_version 1.2.0

  run_script

  [ "$status" -eq 0 ]
  [ "$(create_calls)" = $'release\tcreate\tv1.2.0\t--verify-tag\t--title\tv1.2.0\t--generate-notes\t--notes-start-tag\tv1.1.0\t--latest' ]
  [[ "$output" == *"Created the GitHub release v1.2.0"* ]]
}

@test "the first version has no notes start tag" {
  release_version 0.1.0

  run_script

  [ "$status" -eq 0 ]
  [ "$(create_calls)" = $'release\tcreate\tv0.1.0\t--verify-tag\t--title\tv0.1.0\t--generate-notes\t--latest' ]
}

@test "an existing release is left unchanged" {
  release_version 1.2.0
  export GH_STUB_RELEASES="v1.2.0"

  run_script

  [ "$status" -eq 0 ]
  [ -z "$(create_calls)" ]
  grep -qx $'release\tview\tv1.2.0' "$GH_STUB_LOG"
  [[ "$output" == *"v1.2.0 already exists"* ]]
}

@test "a version lower than the highest vX.Y.Z tag is not marked latest" {
  release_version 1.2.0
  git checkout --quiet -b hotfix v1.2.0
  git checkout --quiet main
  release_version 1.3.0
  git checkout --quiet hotfix
  release_version 1.2.1

  run_script

  [ "$status" -eq 0 ]
  [ "$(create_calls)" = $'release\tcreate\tv1.2.1\t--verify-tag\t--title\tv1.2.1\t--generate-notes\t--notes-start-tag\tv1.2.0\t--latest=false' ]
}

@test "package tags and non-X.Y.Z tags count neither for latest nor for notes" {
  release_version 0.3.0
  git tag vscode-v9.0.0
  git tag mcp-v9.0.0
  git tag v9.0.0-rc.1
  git tag v9.0
  release_version 0.4.0

  run_script

  [ "$status" -eq 0 ]
  [ "$(create_calls)" = $'release\tcreate\tv0.4.0\t--verify-tag\t--title\tv0.4.0\t--generate-notes\t--notes-start-tag\tv0.3.0\t--latest' ]
}

@test "a version without its tag fails without creating anything" {
  release_version 1.2.0
  printf '1.3.0\n' >VERSION
  git commit --quiet -am "chore(release): bump version to 1.3.0"

  run_script

  [ "$status" -eq 1 ]
  [[ "$output" == *"::error::tag v1.3.0 not found"* ]]
  [ -z "$(create_calls)" ]
}

@test "a failed gh release create fails the step" {
  release_version 1.2.0
  export GH_STUB_RELEASE_CREATE_STATUS=1

  run_script

  [ "$status" -ne 0 ]
}

@test "backfill creates the missing releases oldest first, only the highest marked latest" {
  release_version 0.1.0
  release_version 0.2.0
  git tag vscode-v1.0.0
  release_version 0.3.0
  git tag mcp-v1.0.0
  release_version 0.10.0
  export GH_STUB_RELEASES="v0.1.0 vscode-v1.0.0 mcp-v1.0.0"

  run_script --backfill

  [ "$status" -eq 0 ]
  [ "$(create_calls)" = "$(printf '%s\n' \
    $'release\tcreate\tv0.2.0\t--verify-tag\t--title\tv0.2.0\t--generate-notes\t--notes-start-tag\tv0.1.0\t--latest=false' \
    $'release\tcreate\tv0.3.0\t--verify-tag\t--title\tv0.3.0\t--generate-notes\t--notes-start-tag\tv0.2.0\t--latest=false' \
    $'release\tcreate\tv0.10.0\t--verify-tag\t--title\tv0.10.0\t--generate-notes\t--notes-start-tag\tv0.3.0\t--latest')" ]
  ! grep -q $'^release\tview\tvscode-v' "$GH_STUB_LOG"
  ! grep -q $'^release\tview\tmcp-v' "$GH_STUB_LOG"
}

@test "backfill with every release present changes nothing" {
  release_version 0.1.0
  release_version 0.2.0
  export GH_STUB_RELEASES="v0.1.0 v0.2.0"

  run_script --backfill

  [ "$status" -eq 0 ]
  [ -z "$(create_calls)" ]
  [ "$(grep -c $'^release\tview\t' "$GH_STUB_LOG")" -eq 2 ]
}

@test "backfill without vX.Y.Z tags succeeds" {
  git tag vscode-v1.0.0

  run_script --backfill

  [ "$status" -eq 0 ]
  [ ! -s "$GH_STUB_LOG" ]
  [[ "$output" == *"no vX.Y.Z tags"* ]]
}

@test "an unknown argument is a usage error" {
  run_script --all

  [ "$status" -eq 1 ]
  [[ "$output" == *"usage:"* ]]
  [ ! -s "$GH_STUB_LOG" ]
}

@test "the release workflow publishes the release between tag and sync" {
  local tag_line release_line sync_line
  tag_line="$(grep -n 'run: bin/gitflow tag' "$WORKFLOW" | cut -d: -f1)"
  release_line="$(grep -n 'scripts/github-release.sh' "$WORKFLOW" | head -1 | cut -d: -f1)"
  sync_line="$(grep -n 'run: bin/gitflow sync' "$WORKFLOW" | cut -d: -f1)"

  [ -n "$tag_line" ]
  [ -n "$release_line" ]
  [ -n "$sync_line" ]
  [ "$tag_line" -lt "$release_line" ]
  [ "$release_line" -lt "$sync_line" ]
}

@test "the release workflow requests no new permissions" {
  # The `permissions:` block: up to the next top-level key.
  run awk '/^permissions:/ { inside = 1; next } /^[^ #]/ { inside = 0 } inside && NF' "$WORKFLOW"
  [ "$status" -eq 0 ]
  [ "$(printf '%s\n' "$output" | sed 's/ *#.*//')" = "$(printf '  contents: write\n  pull-requests: write')" ]
  [ "$(grep -c 'permissions:' "$WORKFLOW")" -eq 1 ]
}

@test "a manual run of the release workflow backfills, a push publishes the tagged version" {
  run grep -A8 'name: Publish the GitHub Release' "$WORKFLOW"
  [ "$status" -eq 0 ]
  [[ "$output" == *'= workflow_dispatch ]; then'*'scripts/github-release.sh --backfill'*'else'*'scripts/github-release.sh'*'fi'* ]]
}
