# shellcheck shell=bash
# gitflow finish: push the current branch and open its pull request.
# release/hotfix go to the main branch; feat/bugfix/chore/docs go to
# develop. Never merges.

cmd_finish() {
  [ "$#" -eq 0 ] || usage_error "usage: gitflow finish"

  config_load
  git_assert_repo
  git_assert_remote
  git_assert_clean

  local branch version
  branch="$(git_current_branch)"
  finish_assert_branch "$branch"
  if finish_is_work_branch "$branch"; then
    finish_work "$branch"
    return
  fi
  version="$(finish_branch_version "$branch")"

  finish_publish "$GF_MAIN_BRANCH" "$branch" "chore(release): ${version}" "$(finish_pr_body "$version")" \
    "Reminder: merge this pull request with a merge commit, then run 'gitflow tag' on '${GF_MAIN_BRANCH}' and 'gitflow sync'."
}

finish_work() {
  local branch="$1" remote base subjects
  remote="$(git_remote_name)"
  base="${remote}/${GF_DEVELOP_BRANCH}"

  git_fetch
  git_remote_branch_exists "$GF_DEVELOP_BRANCH" || die "branch '${base}' not found on '${remote}'"

  subjects="$(git log --reverse --format='- %s' "${base}..HEAD")"
  [ -n "$subjects" ] || die "nothing to finish: '${branch}' has no commits beyond '${base}'"

  local title="${subjects%%$'\n'*}"
  finish_publish "$GF_DEVELOP_BRANCH" "$branch" "${title#- }" "${subjects}"$'\n\n'"Merge with rebase." \
    "Reminder: merge this pull request with rebase."
}

finish_publish() {
  local base="$1" branch="$2" title="$3" body="$4" reminder="$5" method=rebase
  [ "$base" != "$GF_MAIN_BRANCH" ] || method=merge
  json_result_set base "$(json_str "$base")"
  json_result_set head "$(json_str "$branch")"
  json_result_set mergeMethod "$(json_str "$method")"
  json_result_set pushed false
  git_push_new "$branch" || die "could not push '${branch}' to '$(git_remote_name)'"
  json_result_set pushed true
  pr_open "$base" "$branch" "$title" "$body"
  info "$reminder"
}

finish_is_work_branch() {
  case "$1" in
    feat/?* | bugfix/?* | chore/?* | docs/?*) return 0 ;;
  esac
  return 1
}

finish_assert_branch() {
  finish_is_work_branch "$1" || finish_branch_version "$1" >/dev/null ||
    die "'finish' applies to release/X.Y.Z, hotfix/X.Y.Z and feat|bugfix|chore|docs/<name> branches (current: '${1}')"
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
