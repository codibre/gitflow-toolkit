# shellcheck shell=bash
# gitflow worktree add|list|path: one worktree per git-flow branch, with the
# naming and base rules of start. Never touches the current working tree.
# Runs from any worktree of the repository or from a container directory.

WT_ADD_USAGE="usage: gitflow worktree add <type> <name>"
WT_PATH_USAGE="usage: gitflow worktree path <type> <name>"
WT_LIST_USAGE="usage: gitflow worktree list"

cmd_worktree() {
  [ "$#" -gt 0 ] || usage_error "missing subcommand; accepted subcommands: add, list, path"

  local sub="$1"
  shift
  case "$sub" in
    add | list | path) worktree_json_command "$sub" ;;
  esac
  case "$sub" in
    add) worktree_add "$@" ;;
    list) worktree_list "$@" ;;
    path) worktree_path "$@" ;;
    *) usage_error "unknown subcommand '${sub}'; accepted subcommands: add, list, path" ;;
  esac
}

# The JSON document names the subcommand too (read by json_finish).
worktree_json_command() {
  # shellcheck disable=SC2034
  ! json_enabled || GF_JSON_COMMAND="worktree $1"
}

# worktree_parse_target <usage> <args...>: accepts "<type> <name>" or
# "<type>/<name>" and sets WT_TYPE and WT_NAME, validated as start does;
# release and hotfix take a version as the name.
worktree_parse_target() {
  local usage="$1"
  shift
  case "$#" in
    1)
      case "$1" in
        */*)
          WT_TYPE="${1%%/*}"
          WT_NAME="${1#*/}"
          ;;
        *) usage_error "$usage" ;;
      esac
      ;;
    2)
      WT_TYPE="$1"
      WT_NAME="$2"
      ;;
    *) usage_error "$usage" ;;
  esac

  case "$WT_TYPE" in
    feat | bugfix | chore | docs)
      start_valid_name "$WT_TYPE" "$WT_NAME" ||
        usage_error "invalid name '${WT_NAME}': must match ^[a-z0-9][a-z0-9._-]*\$ and be a valid git branch name"
      ;;
    release | hotfix)
      semver_valid "$WT_NAME" || usage_error "invalid version '${WT_NAME}' (expected X.Y.Z)"
      ;;
    *) usage_error "unknown type '${WT_TYPE}'; accepted types: ${START_TYPES}" ;;
  esac
}

worktree_result_target() {
  json_result_set branch "$(json_str "${WT_TYPE}/${WT_NAME}")"
  json_result_set type "$(json_str "$WT_TYPE")"
  json_result_set name "$(json_str "$WT_NAME")"
}

worktree_path() {
  worktree_parse_target "$WT_PATH_USAGE" "$@"
  wt_prepare
  wt_load_registry

  local i path registered=false
  if i="$(wt_find_branch "${WT_TYPE}/${WT_NAME}")"; then
    path="${WT_PATHS[i]}"
    registered=true
  else
    path="$(wt_target_path "$WT_TYPE" "$WT_NAME")"
  fi
  json_result_set path "$(json_str "$path")"
  json_result_set registered "$registered"

  printf '%s\n' "$path"
  # The exit status tells scripts whether the worktree exists; the JSON
  # document says it in `registered`.
  json_enabled || [ "$registered" = true ] || exit 1
}

worktree_list() {
  [ "$#" -eq 0 ] || usage_error "$WT_LIST_USAGE"
  wt_prepare
  wt_load_registry

  local current='' i
  if [ "$WT_IN_WORKTREE" -eq 1 ]; then
    current="$(git_physical_dir "$(git rev-parse --show-toplevel)")"
  fi

  if json_enabled; then
    worktree_list_json "$current"
    return 0
  fi

  info "Layout: ${WT_LAYOUT} (worktree root: $(wt_root))"
  local branch type state marker
  for ((i = 0; i < WT_COUNT; i++)); do
    [ "${WT_BARE[i]}" -eq 0 ] || continue
    branch="${WT_BRANCHES[i]:-(detached)}"
    type="$(worktree_branch_type "$i")"
    state="$(worktree_state "$i")"
    marker=' '
    [ "${WT_PATHS[i]}" != "$current" ] || marker='*'
    printf '%s %-30s %-8s %-15s %s\n' "$marker" "$branch" "$type" "$state" "${WT_PATHS[i]}"
  done
}

worktree_branch_type() {
  local branch="${WT_BRANCHES[$1]}"
  if [ "${WT_DETACHED[$1]}" -eq 1 ]; then
    branch=''
  fi
  status_branch_type "$branch"
}

# Comma-separated flags: prunable, or clean/dirty, then detached and locked.
worktree_state() {
  local i="$1" state
  if [ "${WT_PRUNABLE[i]}" -eq 1 ]; then
    state=prunable
  else
    case "$(wt_dirty "${WT_PATHS[i]}")" in
      true) state=dirty ;;
      false) state=clean ;;
      *) state=unknown ;;
    esac
  fi
  [ "${WT_DETACHED[i]}" -eq 0 ] || state="${state},detached"
  [ "${WT_LOCKED[i]}" -eq 0 ] || state="${state},locked"
  printf '%s\n' "$state"
}

worktree_list_json() {
  local current="$1" i items='' branch locked dirty main is_current first=1
  for ((i = 0; i < WT_COUNT; i++)); do
    [ "${WT_BARE[i]}" -eq 0 ] || continue
    branch=null
    [ -z "${WT_BRANCHES[i]}" ] || branch="$(json_str "${WT_BRANCHES[i]}")"
    locked=false
    [ "${WT_LOCKED[i]}" -eq 0 ] || locked="$(json_str "${WT_LOCK_REASON[i]}")"
    dirty=null
    if [ "${WT_PRUNABLE[i]}" -eq 0 ]; then
      dirty="$(wt_dirty "${WT_PATHS[i]}")"
      [ -n "$dirty" ] || dirty=null
    fi
    main=false
    [ "$WT_LAYOUT" != clone ] || [ "$first" -eq 0 ] || main=true
    first=0
    is_current=false
    [ "${WT_PATHS[i]}" != "$current" ] || is_current=true
    items="${items:+${items},}$(json_obj \
      path "$(json_str "${WT_PATHS[i]}")" \
      branch "$branch" \
      branchType "$(json_str "$(worktree_branch_type "$i")")" \
      head "$(status_json_str "${WT_HEADS[i]}")" \
      main "$main" \
      current "$is_current" \
      detached "$(json_bool "${WT_DETACHED[i]}")" \
      locked "$locked" \
      prunable "$(json_bool "${WT_PRUNABLE[i]}")" \
      dirty "$dirty")"
  done
  json_result_set layout "$(wt_layout_json)"
  json_result_set worktrees "[${items}]"
}

worktree_add() {
  worktree_parse_target "$WT_ADD_USAGE" "$@"
  case "$WT_TYPE" in
    release | hotfix) usage_error "release and hotfix worktrees are not supported yet" ;;
  esac
  worktree_result_target

  wt_prepare
  git_assert_remote
  git_fetch
  wt_load_registry

  local branch="${WT_TYPE}/${WT_NAME}" remote path i base='' created=true
  remote="$(git_remote_name)"
  path="$(wt_target_path "$WT_TYPE" "$WT_NAME")"
  json_result_set path "$(json_str "$path")"

  if i="$(wt_find_path "$path")"; then
    [ "${WT_PRUNABLE[i]}" -eq 0 ] ||
      die "'${path}' is a registered worktree whose directory is missing; run 'git worktree prune' first"
    [ "${WT_BRANCHES[i]}" = "$branch" ] ||
      die "'${path}' is a worktree of '${WT_BRANCHES[i]:-a detached HEAD}', not of '${branch}'"
    created=false
  else
    if i="$(wt_find_branch "$branch")"; then
      die "branch '${branch}' is already checked out in '${WT_PATHS[i]}'"
    fi
    if [ -e "$path" ] || [ -L "$path" ]; then
      die "'${path}' already exists and is not a worktree of this repository"
    fi
    if i="$(wt_find_parent "$path")"; then
      die "'${path}' is inside the worktree '${WT_PATHS[i]}'; nested worktrees are not supported"
    fi

    if git_local_branch_exists "$branch"; then
      git worktree add --quiet "$path" "$branch" ||
        die "could not create the worktree '${path}'"
    elif git_remote_branch_exists "$branch"; then
      git worktree add --quiet --track -b "$branch" "$path" "${remote}/${branch}" ||
        die "could not create the worktree '${path}'"
    else
      start_require_remote_branch "$GF_DEVELOP_BRANCH"
      base="${remote}/${GF_DEVELOP_BRANCH}"
      git worktree add --quiet --no-track -b "$branch" "$path" "$base" ||
        die "could not create the worktree '${path}'"
    fi
  fi

  path="$(git_physical_dir "$path")"
  json_result_set path "$(json_str "$path")"
  json_result_set base "$(status_json_str "$base")"
  json_result_set created "$created"

  if [ "$created" = false ]; then
    printf "Worktree for '%s' already exists.\n" "$branch" >&2
  elif [ -n "$base" ]; then
    printf "Created '%s' from '%s' in a new worktree.\n" "$branch" "$base" >&2
  else
    printf "Created a worktree for the existing branch '%s'.\n" "$branch" >&2
  fi
  printf '%s\n' "$path"
}
