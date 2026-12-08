#!/usr/bin/env bats

# scripts/verify-package-release.sh vscode: the checks of the extension's
# publish workflow (.github/workflows/publish-vscode.yml) before anything is
# published.

load helpers/common

VERIFY="${GITFLOW_ROOT}/scripts/verify-package-release.sh"

setup() {
  common_setup
  create_scenario
  export GITHUB_OUTPUT="${BATS_TEST_TMPDIR}/github-output"
  : >"$GITHUB_OUTPUT"
}

# Commits VERSION and packages/vscode/package.json on the current branch.
commit_versions() {
  local cli=$1 extension=$2 min_cli=$3
  printf '%s\n' "$cli" >VERSION
  mkdir -p packages/vscode
  printf '{\n  "name": "gitflow-toolkit",\n  "version": "%s",\n  "gitflowToolkit": { "minCliVersion": "%s" }\n}\n' \
    "$extension" "$min_cli" >packages/vscode/package.json
  git add VERSION packages/vscode/package.json
  git commit --quiet -m "chore: versions"
}

# Runs the checks as the workflow does for a pushed tag.
verify_tag() {
  local tag=$1
  git tag "$tag"
  git push --quiet origin "$tag"
  run --separate-stderr env GITHUB_EVENT_NAME=push GITHUB_REF="refs/tags/${tag}" GITHUB_REF_TYPE=tag \
    GITHUB_REF_NAME="$tag" GITHUB_SHA="$(git rev-parse HEAD)" PUBLISH_INPUT= \
    "${GITFLOW_TEST_BASH:-bash}" "$VERIFY" vscode
}

@test "a vscode-v tag on main matching the version, with a recent enough CLI, is published" {
  commit_versions 0.4.0 1.2.0 0.4.0
  git push --quiet origin main

  verify_tag vscode-v1.2.0

  [ "$status" -eq 0 ]
  grep -qx 'publish=true' "$GITHUB_OUTPUT"
  grep -qx 'version=1.2.0' "$GITHUB_OUTPUT"
  grep -qx 'artifact=gitflow-toolkit-1.2.0.vsix' "$GITHUB_OUTPUT"
}

@test "a tag that does not match the package version fails" {
  commit_versions 0.4.0 1.2.0 0.4.0
  git push --quiet origin main

  verify_tag vscode-v1.2.1

  [ "$status" -eq 1 ]
  [[ "$output" == *"vscode-v1.2.1 does not match"*"expected vscode-v1.2.0"* ]]
  [ ! -s "$GITHUB_OUTPUT" ]
}

@test "a tag on a commit that is not on main fails" {
  git checkout --quiet develop
  commit_versions 0.4.0 1.2.0 0.4.0
  git push --quiet origin develop

  verify_tag vscode-v1.2.0

  [ "$status" -eq 1 ]
  [[ "$output" == *"is not on main"* ]]
}

@test "a bundled CLI older than minCliVersion fails" {
  commit_versions 0.3.0 1.2.0 0.4.0
  git push --quiet origin main

  verify_tag vscode-v1.2.0

  [ "$status" -eq 1 ]
  [[ "$output" == *"bundled CLI 0.3.0"*"older than gitflowToolkit.minCliVersion 0.4.0"* ]]
}

@test "a dry run builds from any branch and only warns about an old CLI" {
  git checkout --quiet develop
  commit_versions 0.3.0 1.2.0 0.4.0

  run --separate-stderr env GITHUB_EVENT_NAME=workflow_dispatch GITHUB_REF=refs/heads/develop GITHUB_REF_TYPE=branch \
    GITHUB_REF_NAME=develop GITHUB_SHA="$(git rev-parse HEAD)" PUBLISH_INPUT=false \
    "${GITFLOW_TEST_BASH:-bash}" "$VERIFY" vscode

  [ "$status" -eq 0 ]
  [[ "$output" == *"::warning::"*"0.3.0"* ]]
  grep -qx 'publish=false' "$GITHUB_OUTPUT"
}

@test "publishing by hand outside a tag fails" {
  commit_versions 0.4.0 1.2.0 0.4.0
  git push --quiet origin main

  run --separate-stderr env GITHUB_EVENT_NAME=workflow_dispatch GITHUB_REF=refs/heads/main GITHUB_REF_TYPE=branch \
    GITHUB_REF_NAME=main GITHUB_SHA="$(git rev-parse HEAD)" PUBLISH_INPUT=true \
    "${GITFLOW_TEST_BASH:-bash}" "$VERIFY" vscode

  [ "$status" -eq 1 ]
  [[ "$output" == *"runs on a vscode-vX.Y.Z tag"* ]]
}

@test "the CLI release and CI workflows are not triggered by package tags" {
  local workflow
  for workflow in release ci; do
    # The `on:` block: up to the next top-level key.
    run awk '/^on:/ { inside = 1; next } /^[^ #]/ { inside = 0 } inside' "${GITFLOW_ROOT}/.github/workflows/${workflow}.yml"
    [ "$status" -eq 0 ]
    [ -n "$output" ]
    [[ "$output" != *tags* ]]
  done
}
