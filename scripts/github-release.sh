#!/usr/bin/env bash
# The GitHub Release step of the release workflow (.github/workflows/release.yml),
# run from the root of the checkout after `gitflow tag`:
#   scripts/github-release.sh             release for v<VERSION of HEAD>
#   scripts/github-release.sh --backfill  release for every vX.Y.Z tag without one
# A release is created with `gh release create --verify-tag` (the tag must
# already be on GitHub), titled with the tag, with notes generated since the
# previous vX.Y.Z tag, and marked latest only for the highest vX.Y.Z tag.
# An existing release is never changed, so re-running is a no-op. Package
# tags (vscode-v*, mcp-v*) and anything that is not vX.Y.Z are ignored.
set -euo pipefail

die() {
  printf '::error::%s\n' "$*"
  exit 1
}
usage_error() { die "$@"; }

# shellcheck source=lib/semver.sh
. "$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/lib/semver.sh"

# Prints the vX.Y.Z tags, lowest version first.
release_tags() {
  local tag
  git tag -l 'v[0-9]*.[0-9]*.[0-9]*' | while IFS= read -r tag; do
    if semver_valid "${tag#v}"; then printf '%s\n' "${tag#v}"; fi
  done | sort -t. -k1,1n -k2,2n -k3,3n | sed 's/^/v/'
}

# publish <tag> <previous tag or empty> <highest tag>
publish() {
  local tag=$1 previous=$2 highest=$3
  if gh release view "$tag" >/dev/null 2>&1; then
    printf 'The GitHub release %s already exists; nothing to do.\n' "$tag"
    return 0
  fi
  set -- "$tag" --verify-tag --title "$tag" --generate-notes
  if [ -n "$previous" ]; then set -- "$@" --notes-start-tag "$previous"; fi
  if [ "$tag" = "$highest" ]; then set -- "$@" --latest; else set -- "$@" --latest=false; fi
  gh release create "$@" >/dev/null
  printf 'Created the GitHub release %s.\n' "$tag"
}

mode=current
case "$#:${1-}" in
  0:) ;;
  1:--backfill) mode=backfill ;;
  *) usage_error "usage: $0 [--backfill]" ;;
esac

tags="$(release_tags)"
highest="$(printf '%s\n' "$tags" | tail -n 1)"

if [ "$mode" = current ]; then
  target="v$(git show HEAD:VERSION | tr -d '[:space:]')"
  printf '%s\n' "$tags" | grep -qx -- "$target" || die "tag ${target} not found: run gitflow tag first"
fi

[ -n "$tags" ] || {
  printf 'There are no vX.Y.Z tags; nothing to do.\n'
  exit 0
}

previous=""
for tag in $tags; do
  if [ "$mode" = backfill ] || [ "$tag" = "$target" ]; then
    publish "$tag" "$previous" "$highest"
  fi
  previous=$tag
done
