# shellcheck shell=bash
# Git interaction behind small functions. The remote is ${GF_REMOTE:-origin}.

git_remote_name() {
  printf '%s\n' "${GF_REMOTE:-origin}"
}

git_assert_repo() {
  if [ "$(git rev-parse --is-inside-work-tree 2>/dev/null)" != "true" ]; then
    die "not inside a git work tree"
  fi

  # Checked before detached HEAD: a rebase detaches HEAD and the
  # in-progress operation is the more useful message.
  local operation
  operation="$(git_operation_in_progress)"
  [ -z "$operation" ] || die "a ${operation} is in progress; finish or abort it first"

  git symbolic-ref --quiet HEAD >/dev/null || die "HEAD is detached; check out a branch first"
}

# Prints the operation in progress (rebase, merge, cherry-pick, revert or
# bisect), or nothing.
git_operation_in_progress() {
  local marker
  for marker in rebase-merge:rebase rebase-apply:rebase MERGE_HEAD:merge \
    CHERRY_PICK_HEAD:cherry-pick REVERT_HEAD:revert BISECT_LOG:bisect; do
    if [ -e "$(git rev-parse --git-path "${marker%%:*}")" ]; then
      printf '%s\n' "${marker#*:}"
      return 0
    fi
  done
}

git_assert_remote() {
  local remote name
  remote="$(git_remote_name)"
  while IFS= read -r name; do
    [ "$name" = "$remote" ] && return 0
  done <<EOF
$(git remote)
EOF
  die "remote '${remote}' not found"
}

git_assert_clean() {
  if [ -n "$(git status --porcelain)" ]; then
    die "working tree has uncommitted or untracked changes; commit or stash them first"
  fi
}

git_fetch() {
  local remote
  remote="$(git_remote_name)"
  git fetch --prune --tags --quiet "$remote" || die "could not fetch from '${remote}'"
}

# The physical path of directory $1 in the form git prints paths. Under Git
# for Windows bash (MSYS2/Cygwin) that is the Windows form (C:/x, from the
# MSYS builtin `pwd -W`), not an MSYS path such as /c/x or a mount such as
# /tmp/x that Windows programs cannot read; elsewhere `pwd -P`.
git_physical_dir() {
  (
    cd "$1" || exit 1
    pwd -W 2>/dev/null || pwd -P
  )
}

git_current_branch() {
  git symbolic-ref --quiet --short HEAD
}

git_local_branch_exists() {
  git show-ref --verify --quiet "refs/heads/$1"
}

git_remote_branch_exists() {
  git show-ref --verify --quiet "refs/remotes/$(git_remote_name)/$1"
}

git_remote_branches() {
  local prefix ref
  prefix="refs/remotes/$(git_remote_name)/"
  git for-each-ref --sort=refname --format='%(refname)' "${prefix}$1" | while IFS= read -r ref; do
    printf '%s\n' "${ref#"$prefix"}"
  done
}

git_tags() {
  local prefix="$1" tag
  git for-each-ref --sort=refname --format='%(refname)' refs/tags | while IFS= read -r tag; do
    tag="${tag#refs/tags/}"
    case "$tag" in
      "$prefix"*) printf '%s\n' "$tag" ;;
    esac
  done
}

git_show_file() {
  local ref="$1" path="$2" dest="$3"
  git cat-file -e "${ref}:${path}" 2>/dev/null || die "'${path}' not found on '${ref}'"
  git cat-file blob "${ref}:${path}" >"$dest"
}

git_create_branch() {
  git switch --quiet --no-track -c "$1" "$2"
}

git_commit_paths() {
  local message="$1"
  shift
  git add -- "$@"
  git commit --quiet -m "$message" -- "$@"
}

git_push_new() {
  git push --quiet -u "$(git_remote_name)" "$1"
}

git_remote_web_url() {
  local url path
  url="$(git remote get-url "$(git_remote_name)" 2>/dev/null)" || return 0
  case "$url" in
    git@github.com:*) path="${url#git@github.com:}" ;;
    ssh://git@github.com/*) path="${url#ssh://git@github.com/}" ;;
    https://github.com/*) path="${url#https://github.com/}" ;;
    https://*@github.com/*)
      case "${url#https://}" in
        */*@github.com/*) return 0 ;;
      esac
      path="${url#https://*@github.com/}"
      ;;
    *) return 0 ;;
  esac
  path="${path%/}"
  path="${path%.git}"
  case "$path" in
    */*/* | /* | */ | '') return 0 ;;
    */*) printf 'https://github.com/%s\n' "$path" ;;
  esac
}
