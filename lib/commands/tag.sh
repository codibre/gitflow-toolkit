# shellcheck shell=bash
# gitflow tag: tag the main branch HEAD with the version of its committed version file.

cmd_tag() {
  [ "$#" -eq 0 ] || usage_error "usage: gitflow tag"

  config_load
  git_assert_repo
  git_assert_remote

  tag_assert_main_branch
  git_fetch
  adapter_detect

  local version tag remote head
  version="$(tag_committed_version)"
  tag="${GF_TAG_PREFIX}${version}"
  remote="$(git_remote_name)"
  head="$(git rev-parse HEAD)"
  json_result_set tag "$(json_str "$tag")"
  json_result_set version "$(json_str "$version")"
  json_result_set commit "$(json_str "$head")"
  json_result_set created false
  json_result_set pushed false

  if tag_exists_on "$tag" "$head"; then
    if [ -z "$(git ls-remote --tags "$remote" "refs/tags/${tag}")" ]; then
      tag_push "$tag" "$remote"
    fi
    info "Tag '${tag}' already points to HEAD; nothing to do."
    return 0
  fi

  git tag -a "$tag" -m "Release ${version}"
  json_result_set created true
  tag_push "$tag" "$remote"
  info "Tagged $(git rev-parse --short HEAD) as '${tag}' and pushed it to '${remote}'."
}

tag_assert_main_branch() {
  local branch
  branch="$(git_current_branch)"
  [ "$branch" = "$GF_MAIN_BRANCH" ] ||
    die "'tag' must run on '${GF_MAIN_BRANCH}' (current: '${branch}')"
}

# tag_exists_on <tag> <commit>: succeeds when the tag points to the commit,
# fails when the tag does not exist and exits when it is on another commit.
tag_exists_on() {
  git show-ref --verify --quiet "refs/tags/$1" || return 1
  [ "$(git rev-parse "$1^{commit}")" = "$2" ] ||
    die "tag '$1' already exists on a different commit"
}

# Reads from HEAD, not the working tree, so uncommitted edits never leak into
# the tag. Runs in a subshell so the EXIT trap only cleans up its temp dir.
# No locals here: bash 3.2 runs the trap after leaving the function scope.
tag_committed_version() {
  (
    tag_tmpdir="$(mktemp -d "${TMPDIR:-/tmp}/gitflow-tag.XXXXXX")" || die "cannot create a temporary directory"
    trap 'rm -rf "$tag_tmpdir"' EXIT
    tag_file="${tag_tmpdir}/${GF_ADAPTER_FILE##*/}"
    git_show_file HEAD "$GF_ADAPTER_FILE" "$tag_file"
    adapter_get "$tag_file"
  )
}

tag_push() {
  git push --quiet "$2" "refs/tags/$1" || die "could not push tag '$1' to '$2'"
  json_result_set pushed true
}
