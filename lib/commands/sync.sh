# shellcheck shell=bash
# gitflow sync: open the back-merge pull request from main. Works only with
# remote refs and never pushes, so any branch and a dirty tree are fine.

cmd_sync() {
  [ "$#" -eq 0 ] || usage_error "usage: gitflow sync"

  config_load
  git_assert_repo
  git_assert_remote
  git_fetch

  local remote target
  remote="$(git_remote_name)"
  git_remote_branch_exists "$GF_MAIN_BRANCH" ||
    die "branch '${remote}/${GF_MAIN_BRANCH}' not found on '${remote}'"
  target="$(sync_target)"
  json_result_set base "$(json_str "$target")"
  json_result_set head "$(json_str "$GF_MAIN_BRANCH")"
  json_result_set mergeMethod '"merge"'

  if [ "$(git rev-list --count "${remote}/${target}..${remote}/${GF_MAIN_BRANCH}")" -eq 0 ]; then
    info "Nothing to sync: '${target}' already contains '${GF_MAIN_BRANCH}'."
    json_result_set upToDate true
    pr_result '' '' ''
    return 0
  fi
  json_result_set upToDate false

  pr_open "$target" "$GF_MAIN_BRANCH" \
    "chore(release): back-merge ${GF_MAIN_BRANCH} into ${target}" \
    "Bring the changes released on ${GF_MAIN_BRANCH} back into ${target}.

Merge with a merge commit (not rebase or squash) so both branches keep a shared history."
  info "Reminder: merge this pull request with a merge commit."
}

# Prints the open release branch, or the develop branch when none is open.
sync_target() {
  local release remote
  release="$(sync_open_release)" || exit 1
  if [ -n "$release" ]; then
    printf '%s\n' "$release"
    return 0
  fi

  remote="$(git_remote_name)"
  git_remote_branch_exists "$GF_DEVELOP_BRANCH" ||
    die "branch '${remote}/${GF_DEVELOP_BRANCH}' not found on '${remote}'"
  printf '%s\n' "$GF_DEVELOP_BRANCH"
}

# Prints the release/X.Y.Z branch open on the remote, or nothing; fails when
# more than one is open.
sync_open_release() {
  local branch releases="" count=0
  while IFS= read -r branch; do
    [ -n "$branch" ] || continue
    semver_valid "${branch#release/}" || continue
    releases="${releases:+${releases} }${branch}"
    count=$((count + 1))
  done <<EOF_BRANCHES
$(git_remote_branches 'release/*')
EOF_BRANCHES

  [ "$count" -le 1 ] || die "more than one release branch is open: ${releases}"
  [ "$count" -eq 0 ] || printf '%s\n' "$releases"
}
