#!/usr/bin/env bash
# Checks run by .github/workflows/publish-vscode.yml before the extension is
# published, from the root of the checkout:
# - a publishing run is a push of the tag vscode-vX.Y.Z (or a manual run with
#   publish=true on that tag), X.Y.Z is packages/vscode/package.json version,
#   and the tagged commit is on origin/main;
# - the bundled CLI (VERSION) is at least gitflowToolkit.minCliVersion
#   (a dry run only warns).
# Reads GITHUB_EVENT_NAME, GITHUB_REF, GITHUB_REF_TYPE, GITHUB_REF_NAME,
# GITHUB_SHA and PUBLISH_INPUT; writes publish, version and vsix to
# GITHUB_OUTPUT.
set -euo pipefail

die() {
  printf '::error::%s\n' "$*"
  exit 1
}
usage_error() { die "$@"; }

# shellcheck source=lib/semver.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)/lib/semver.sh"

manifest=packages/vscode/package.json
[ -f "$manifest" ] || die "${manifest} not found: run from the root of the checkout"
name="$(node -p "require('./${manifest}').name")"
version="$(node -p "require('./${manifest}').version")"
min_cli="$(node -p "require('./${manifest}').gitflowToolkit.minCliVersion")"
cli="$(tr -d '[:space:]' <VERSION)"

publish=false
if [ "${GITHUB_EVENT_NAME-}" = push ] || [ "${PUBLISH_INPUT-}" = true ]; then
  publish=true
fi
printf 'extension %s, bundled CLI %s, minCliVersion %s, publish %s\n' "$version" "$cli" "$min_cli" "$publish"

cli_ok=true
[ "$(semver_cmp "$cli" "$min_cli")" != -1 ] || cli_ok=false

if [ "$publish" = true ]; then
  [ "${GITHUB_REF_TYPE-}" = tag ] || die "publishing runs on a vscode-vX.Y.Z tag; this run is on ${GITHUB_REF-}"
  [ "${GITHUB_REF_NAME-}" = "vscode-v${version}" ] ||
    die "tag ${GITHUB_REF_NAME-} does not match ${manifest} version ${version} (expected vscode-v${version})"
  git fetch --quiet origin main
  git merge-base --is-ancestor "${GITHUB_SHA-}" origin/main ||
    die "${GITHUB_REF_NAME} (${GITHUB_SHA-}) is not on main: tag a commit of main"
  [ "$cli_ok" = true ] ||
    die "the bundled CLI ${cli} (VERSION) is older than gitflowToolkit.minCliVersion ${min_cli}"
elif [ "$cli_ok" != true ]; then
  printf '::warning::the bundled CLI %s is older than minCliVersion %s: this .vsix could not be published\n' "$cli" "$min_cli"
fi

{
  printf 'publish=%s\n' "$publish"
  printf 'version=%s\n' "$version"
  printf 'vsix=%s-%s.vsix\n' "$name" "$version"
} >>"${GITHUB_OUTPUT:-/dev/null}"
