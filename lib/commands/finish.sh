# shellcheck shell=bash
# gitflow finish: push the current release/hotfix branch and open its
# pull request into the main branch. Never merges.

cmd_finish() {
  [ "$#" -eq 0 ] || usage_error "usage: gitflow finish"

  config_load
  git_assert_repo
  git_assert_remote
  git_assert_clean

  local branch version
  branch="$(git_current_branch)"
  version="$(finish_branch_version "$branch")" ||
    die "'finish' applies to release/X.Y.Z and hotfix/X.Y.Z branches (current: '${branch}')"

  git_push_new "$branch" || die "could not push '${branch}' to '$(git_remote_name)'"

  pr_open "$GF_MAIN_BRANCH" "$branch" "chore(release): ${version}" "$(finish_pr_body "$version")"
  info "Reminder: merge this pull request with a merge commit, then run 'gitflow tag' on '${GF_MAIN_BRANCH}' and 'gitflow sync'."
}

finish_branch_version() {
  local branch="$1" version
  case "$branch" in
    release/* | hotfix/*) version="${branch#*/}" ;;
    *) return 1 ;;
  esac
  semver_valid "$version" || return 1
  printf '%s\n' "$version"
}

finish_pr_body() {
  local version="$1"
  printf 'Release %s.\n\n' "$version"
  printf "Merge with a merge commit (not rebase or squash) so %s and %s keep a shared history. After merging, run 'gitflow tag' on %s and 'gitflow sync'." \
    "$GF_MAIN_BRANCH" "$GF_DEVELOP_BRANCH" "$GF_MAIN_BRANCH"
}
