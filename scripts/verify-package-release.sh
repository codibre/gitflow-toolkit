#!/usr/bin/env bash
# Checks run by the package publish workflows (.github/workflows/publish-vscode.yml
# and publish-mcp.yml) before a package is published, from the root of the
# checkout:
#   scripts/verify-package-release.sh <vscode|mcp>
# - a publishing run is a push of the tag <package>-vX.Y.Z (or a manual run
#   with publish=true on that tag), X.Y.Z is packages/<package>/package.json
#   version, and the tagged commit is on origin/main;
# - the bundled CLI (VERSION) is at least gitflowToolkit.minCliVersion
#   (a dry run only warns).
# Reads GITHUB_EVENT_NAME, GITHUB_REF, GITHUB_REF_TYPE, GITHUB_REF_NAME,
# GITHUB_SHA and PUBLISH_INPUT; writes publish, version and artifact (the
# file the package build makes: .vsix or npm tarball) to GITHUB_OUTPUT.
set -euo pipefail

die() {
  printf '::error::%s\n' "$*"
  exit 1
}
usage_error() { die "$@"; }

# shellcheck source=lib/semver.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/lib/semver.sh"

package="${1-}"
case "$package" in
  vscode | mcp) ;;
  *) die "usage: $0 <vscode|mcp>" ;;
esac
prefix="${package}-v"

manifest="packages/${package}/package.json"
[ -f "$manifest" ] || die "${manifest} not found: run from the root of the checkout"
name="$(node -p "require('./${manifest}').name")"
version="$(node -p "require('./${manifest}').version")"
min_cli="$(node -p "require('./${manifest}').gitflowToolkit.minCliVersion")"
cli="$(tr -d '[:space:]' <VERSION)"

case "$package" in
  vscode) artifact="${name}-${version}.vsix" ;;
  # npm pack: @scope/name -> scope-name-X.Y.Z.tgz
  mcp) artifact="$(printf '%s' "$name" | sed -e 's/^@//' -e 's#/#-#')-${version}.tgz" ;;
esac

publish=false
if [ "${GITHUB_EVENT_NAME-}" = push ] || [ "${PUBLISH_INPUT-}" = true ]; then
  publish=true
fi
printf '%s %s, bundled CLI %s, minCliVersion %s, publish %s\n' "$package" "$version" "$cli" "$min_cli" "$publish"

cli_ok=true
[ "$(semver_cmp "$cli" "$min_cli")" != -1 ] || cli_ok=false

if [ "$publish" = true ]; then
  [ "${GITHUB_REF_TYPE-}" = tag ] || die "publishing runs on a ${prefix}X.Y.Z tag; this run is on ${GITHUB_REF-}"
  [ "${GITHUB_REF_NAME-}" = "${prefix}${version}" ] ||
    die "tag ${GITHUB_REF_NAME-} does not match ${manifest} version ${version} (expected ${prefix}${version})"
  git fetch --quiet origin main
  git merge-base --is-ancestor "${GITHUB_SHA-}" origin/main ||
    die "${GITHUB_REF_NAME} (${GITHUB_SHA-}) is not on main: tag a commit of main"
  [ "$cli_ok" = true ] ||
    die "the bundled CLI ${cli} (VERSION) is older than gitflowToolkit.minCliVersion ${min_cli}"
elif [ "$cli_ok" != true ]; then
  printf '::warning::the bundled CLI %s is older than minCliVersion %s: this %s package could not be published\n' "$cli" "$min_cli" "$package"
fi

{
  printf 'publish=%s\n' "$publish"
  printf 'version=%s\n' "$version"
  printf 'artifact=%s\n' "$artifact"
} >>"${GITHUB_OUTPUT:-/dev/null}"
