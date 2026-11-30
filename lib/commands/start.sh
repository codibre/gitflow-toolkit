# shellcheck shell=bash
# gitflow start <type> [args]

START_TYPES="feat, bugfix, chore, docs, release, hotfix"

cmd_start() {
  [ "$#" -gt 0 ] || usage_error "missing type; accepted types: ${START_TYPES}"

  local type="$1"
  shift
  case "$type" in
    feat | bugfix | chore | docs)
      [ "$#" -eq 1 ] || usage_error "usage: gitflow start ${type} <name>"
      start_work_branch "$type" "$1"
      ;;
    release | hotfix) die "'start ${type}' is not implemented yet" ;;
    *) usage_error "unknown type '${type}'; accepted types: ${START_TYPES}" ;;
  esac
}

start_valid_name() {
  local type="$1" name="$2"
  local name_re='^[a-z0-9][a-z0-9._-]*$'
  [[ "$name" =~ $name_re ]] || return 1
  git check-ref-format --branch "${type}/${name}" >/dev/null 2>&1
}

start_work_branch() {
  local type="$1" name="$2"
  local branch="${type}/${name}"

  start_valid_name "$type" "$name" ||
    usage_error "invalid name '${name}': must match ^[a-z0-9][a-z0-9._-]*\$ and be a valid git branch name"

  config_load
  git_assert_repo
  git_assert_remote
  git_assert_clean
  git_fetch

  local remote base
  remote="$(git_remote_name)"
  base="${remote}/${GF_DEVELOP_BRANCH}"
  git_remote_branch_exists "$GF_DEVELOP_BRANCH" ||
    die "branch '${base}' not found; create '${GF_DEVELOP_BRANCH}' on '${remote}' first"
  ! git_local_branch_exists "$branch" || die "branch '${branch}' already exists locally"
  ! git_remote_branch_exists "$branch" || die "branch '${branch}' already exists on '${remote}'"

  git_create_branch "$branch" "$base"
  info "Switched to a new branch '${branch}' from '${base}'"
}
