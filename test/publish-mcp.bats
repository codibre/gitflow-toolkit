#!/usr/bin/env bats

# scripts/verify-package-release.sh mcp: the checks of the MCP server's
# publish workflow (.github/workflows/publish-mcp.yml) before anything is
# published.

load helpers/common

VERIFY="${GITFLOW_ROOT}/scripts/verify-package-release.sh"

setup() {
  common_setup
  create_scenario
  export GITHUB_OUTPUT="${BATS_TEST_TMPDIR}/github-output"
  : >"$GITHUB_OUTPUT"
}

# Commits VERSION and packages/mcp/package.json on the current branch.
commit_versions() {
  local cli=$1 server=$2 min_cli=$3
  printf '%s\n' "$cli" >VERSION
  mkdir -p packages/mcp
  printf '{\n  "name": "@codibre/gitflow-toolkit-mcp",\n  "version": "%s",\n  "gitflowToolkit": { "minCliVersion": "%s" }\n}\n' \
    "$server" "$min_cli" >packages/mcp/package.json
  git add VERSION packages/mcp/package.json
  git commit --quiet -m "chore: versions"
}

# Runs the checks as the workflow does for a pushed tag.
verify_tag() {
  local tag=$1
  git tag "$tag"
  git push --quiet origin "$tag"
  run --separate-stderr env GITHUB_EVENT_NAME=push GITHUB_REF="refs/tags/${tag}" GITHUB_REF_TYPE=tag \
    GITHUB_REF_NAME="$tag" GITHUB_SHA="$(git rev-parse HEAD)" PUBLISH_INPUT= \
    "${GITFLOW_TEST_BASH:-bash}" "$VERIFY" mcp
}

@test "an mcp-v tag on main matching the version, with a recent enough CLI, is published as the npm tarball" {
  commit_versions 0.4.0 0.2.0 0.4.0
  git push --quiet origin main

  verify_tag mcp-v0.2.0

  [ "$status" -eq 0 ]
  grep -qx 'publish=true' "$GITHUB_OUTPUT"
  grep -qx 'version=0.2.0' "$GITHUB_OUTPUT"
  grep -qx 'artifact=codibre-gitflow-toolkit-mcp-0.2.0.tgz' "$GITHUB_OUTPUT"
}

@test "an mcp tag that does not match the package version fails" {
  commit_versions 0.4.0 0.2.0 0.4.0
  git push --quiet origin main

  verify_tag mcp-v0.2.1

  [ "$status" -eq 1 ]
  [[ "$output" == *"mcp-v0.2.1 does not match packages/mcp/package.json"*"expected mcp-v0.2.0"* ]]
  [ ! -s "$GITHUB_OUTPUT" ]
}

@test "a vscode tag does not publish the MCP server" {
  commit_versions 0.4.0 0.2.0 0.4.0
  git push --quiet origin main

  verify_tag vscode-v0.2.0

  [ "$status" -eq 1 ]
  [[ "$output" == *"expected mcp-v0.2.0"* ]]
}

@test "an mcp tag on a commit that is not on main fails" {
  git checkout --quiet develop
  commit_versions 0.4.0 0.2.0 0.4.0
  git push --quiet origin develop

  verify_tag mcp-v0.2.0

  [ "$status" -eq 1 ]
  [[ "$output" == *"is not on main"* ]]
}

@test "an MCP server bundling a CLI older than minCliVersion fails" {
  commit_versions 0.3.0 0.2.0 0.4.0
  git push --quiet origin main

  verify_tag mcp-v0.2.0

  [ "$status" -eq 1 ]
  [[ "$output" == *"bundled CLI 0.3.0"*"older than gitflowToolkit.minCliVersion 0.4.0"* ]]
}

@test "an MCP dry run builds from any branch and only warns about an old CLI" {
  git checkout --quiet develop
  commit_versions 0.3.0 0.2.0 0.4.0

  run --separate-stderr env GITHUB_EVENT_NAME=workflow_dispatch GITHUB_REF=refs/heads/develop GITHUB_REF_TYPE=branch \
    GITHUB_REF_NAME=develop GITHUB_SHA="$(git rev-parse HEAD)" PUBLISH_INPUT=false \
    "${GITFLOW_TEST_BASH:-bash}" "$VERIFY" mcp

  [ "$status" -eq 0 ]
  [[ "$output" == *"::warning::"*"0.3.0"*"mcp package"* ]]
  grep -qx 'publish=false' "$GITHUB_OUTPUT"
  grep -qx 'artifact=codibre-gitflow-toolkit-mcp-0.2.0.tgz' "$GITHUB_OUTPUT"
}

@test "the package verifier rejects an unknown package" {
  run --separate-stderr "${GITFLOW_TEST_BASH:-bash}" "$VERIFY" cli

  [ "$status" -eq 1 ]
  [[ "$output" == *"usage:"*"<vscode|mcp>"* ]]
}
