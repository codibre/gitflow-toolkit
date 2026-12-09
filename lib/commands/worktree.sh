# shellcheck shell=bash
# gitflow worktree add|list|path: one worktree per git-flow branch, with the
# naming and base rules of start. Never touches the current working tree.
# Runs from any worktree of the repository or from a container directory.

WT_ADD_USAGE="usage: gitflow worktree add <type> <name> | release [--major | --version X.Y.Z] | hotfix"
WT_PATH_USAGE="usage: gitflow worktree path <type> <name>"
WT_LIST_USAGE="usage: gitflow worktree list"
WT_REMOVE_USAGE="usage: gitflow worktree remove <type> <name> [--force] [--delete-branch] [--offline]"

cmd_worktree() {
  [ "$#" -gt 0 ] || usage_error "missing subcommand; accepted subcommands: add, list, path, remove"

  local sub="$1"
  shift
  case "$sub" in
    add | list | path | remove) worktree_json_command "$sub" ;;
  esac
  case "$sub" in
    add) worktree_add "$@" ;;
    list) worktree_list "$@" ;;
    path) worktree_path "$@" ;;
    remove) worktree_remove "$@" ;;
    *) usage_error "unknown subcommand '${sub}'; accepted subcommands: add, list, path, remove" ;;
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

# worktree_add [options] <type> <name> | release [--major | --version X.Y.Z]
# | hotfix | release|hotfix <X.Y.Z>
worktree_add() {
  local bump=minor explicit='' major=0 version=0
  local -a positional=()
  WT_BOOTSTRAP=1
  WT_HOOKS=1
  WT_TRUST=0
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --major)
        [ "$major" -eq 0 ] || usage_error "$WT_ADD_USAGE"
        major=1
        bump=major
        ;;
      --version)
        if [ "$version" -eq 1 ] || [ "$#" -lt 2 ]; then
          usage_error "$WT_ADD_USAGE"
        fi
        version=1
        explicit="$2"
        shift
        ;;
      --no-bootstrap) WT_BOOTSTRAP=0 ;;
      --no-hooks) WT_HOOKS=0 ;;
      --trust-hooks) WT_TRUST=1 ;;
      -*) usage_error "$WT_ADD_USAGE" ;;
      *) positional+=("$1") ;;
    esac
    shift
  done
  if [ "$major" -eq 1 ] && [ "$version" -eq 1 ]; then
    usage_error "--major and --version are mutually exclusive"
  fi
  if [ "$WT_HOOKS" -eq 0 ] && [ "$WT_TRUST" -eq 1 ]; then
    usage_error "--no-hooks and --trust-hooks are mutually exclusive"
  fi
  set -- ${positional[@]+"${positional[@]}"}

  if [ "$#" -eq 1 ] && { [ "$1" = release ] || [ "$1" = hotfix ]; }; then
    if [ "$1" = hotfix ] && [ $((major + version)) -gt 0 ]; then
      usage_error "$WT_ADD_USAGE"
    fi
    [ "$version" -eq 0 ] || semver_require "$explicit"
    worktree_add_versioned "$1" "$bump" "$explicit"
    return
  fi
  [ $((major + version)) -eq 0 ] || usage_error "$WT_ADD_USAGE"
  worktree_parse_target "$WT_ADD_USAGE" "$@"
  worktree_add_branch
}

# Preconditions shared by every add: repository, configuration, remote, a
# fresh fetch and the worktree registry. Never checks the current tree.
worktree_add_preflight() {
  wt_prepare
  git_assert_remote
  git_fetch
  wt_load_registry
}

# worktree_check_target <path> <branch>: sets WT_RESUME to 1 when <path> is
# already the worktree of <branch>; fails on any other conflict.
worktree_check_target() {
  local path="$1" branch="$2" i
  WT_RESUME=0
  if i="$(wt_find_path "$path")"; then
    [ "${WT_PRUNABLE[i]}" -eq 0 ] ||
      die "'${path}' is a registered worktree whose directory is missing; run 'git worktree prune' first"
    [ "${WT_BRANCHES[i]}" = "$branch" ] ||
      die "'${path}' is a worktree of '${WT_BRANCHES[i]:-a detached HEAD}', not of '${branch}'"
    WT_RESUME=1
    return 0
  fi
  if i="$(wt_find_branch "$branch")"; then
    die "branch '${branch}' is already checked out in '${WT_PATHS[i]}'"
  fi
  if [ -e "$path" ] || [ -L "$path" ]; then
    die "'${path}' already exists and is not a worktree of this repository"
  fi
  if i="$(wt_find_parent "$path")"; then
    die "'${path}' is inside the worktree '${WT_PATHS[i]}'; nested worktrees are not supported"
  fi
}

# Work branches (new, local or remote) and existing release/hotfix branches.
worktree_add_branch() {
  local branch="${WT_TYPE}/${WT_NAME}" remote path base=''
  worktree_result_target
  case "$WT_TYPE" in
    release | hotfix)
      json_result_set version "$(json_str "$WT_NAME")"
      json_result_set pushed false
      ;;
  esac

  worktree_add_preflight
  remote="$(git_remote_name)"
  path="$(wt_target_path "$WT_TYPE" "$WT_NAME")"
  json_result_set path "$(json_str "$path")"
  worktree_check_target "$path" "$branch"

  if [ "$WT_RESUME" -eq 1 ]; then
    printf "Worktree for '%s' already exists.\n" "$branch" >&2
  elif git_local_branch_exists "$branch"; then
    git worktree add --quiet "$path" "$branch" ||
      die "could not create the worktree '${path}'"
    printf "Created a worktree for the existing branch '%s'.\n" "$branch" >&2
  elif git_remote_branch_exists "$branch"; then
    git worktree add --quiet --track -b "$branch" "$path" "${remote}/${branch}" ||
      die "could not create the worktree '${path}'"
    printf "Created a worktree for '%s' tracking '%s'.\n" "$branch" "${remote}/${branch}" >&2
  else
    case "$WT_TYPE" in
      release | hotfix)
        die "branch '${branch}' not found locally or on '${remote}'; to start a new ${WT_TYPE} run 'gitflow worktree add ${WT_TYPE}'"
        ;;
    esac
    start_require_remote_branch "$GF_DEVELOP_BRANCH"
    base="${remote}/${GF_DEVELOP_BRANCH}"
    git worktree add --quiet --no-track -b "$branch" "$path" "$base" ||
      die "could not create the worktree '${path}'"
    printf "Created '%s' from '%s' in a new worktree.\n" "$branch" "$base" >&2
  fi
  worktree_add_finish "$path" "$base"
}

# worktree_add_versioned <release|hotfix> <bump> [explicit]: the rules of
# start release|hotfix, with the branch created, bumped and pushed in a new
# worktree; the current tree is never switched.
worktree_add_versioned() {
  local type="$1" bump="$2" explicit="${3-}" base_branch remote path

  worktree_add_preflight
  remote="$(git_remote_name)"
  base_branch="$GF_DEVELOP_BRANCH"
  if [ "$type" = hotfix ]; then
    base_branch="$GF_MAIN_BRANCH"
    bump="patch"
  fi
  start_require_remote_branch "$base_branch"
  [ "$type" != release ] || start_assert_no_open_release

  # The new branch has no worktree yet: the adapter reads the base (lib/adapter.sh).
  # shellcheck disable=SC2034
  GF_ADAPTER_REF="refs/remotes/${remote}/${base_branch}"
  start_versioned_resolve "$type" "$base_branch" "$bump" "$explicit"
  # shellcheck disable=SC2034
  GF_ADAPTER_REF=
  WT_TYPE="$type"
  WT_NAME="$START_VERSION"
  json_result_set name "$(json_str "$WT_NAME")"

  path="$(wt_target_path "$WT_TYPE" "$WT_NAME")"
  json_result_set path "$(json_str "$path")"
  worktree_check_target "$path" "$START_BRANCH"
  [ "$WT_RESUME" -eq 0 ] || die "'${path}' is already a worktree of '${START_BRANCH}'"

  git worktree add --quiet --no-track -b "$START_BRANCH" "$path" "$START_BASE" ||
    die "could not create the worktree '${path}'"
  path="$(git_physical_dir "$path")"
  (
    unset GIT_DIR GIT_WORK_TREE
    cd "$path" || exit 1
    start_versioned_publish "$type" "gitflow worktree add ${type}" worktree_abandon "$path" "$START_BRANCH"
  ) || exit "$?"

  printf "Created '%s' from '%s' with version %s and pushed it to '%s'.\n" \
    "$START_BRANCH" "$START_BASE" "$START_VERSION" "$remote" >&2
  worktree_add_finish "$path" "$START_BASE"
}

# worktree_abandon <path> <branch>: rollback of a versioned add before the
# push. Runs inside the new worktree, so it leaves it first.
worktree_abandon() {
  local path="$1" branch="$2"
  cd "$WT_ANCHOR" || cd / || return 1
  git --git-dir="$WT_COMMON_DIR" worktree remove --force "$path" 2>/dev/null ||
    rm -rf "$path"
  git --git-dir="$WT_COMMON_DIR" worktree prune
  git --git-dir="$WT_COMMON_DIR" branch --quiet -D "$branch" 2>/dev/null || true
  worktree_prune_parents "$path"
}

# Removes the directories left empty between <path> and the worktree root.
worktree_prune_parents() {
  local dir root
  root="$(wt_root)"
  dir="$(dirname "$1")"
  while [ "$dir" != "$root" ]; do
    case "$dir/" in
      "${root%/}/"*) ;;
      *) break ;;
    esac
    rmdir "$dir" 2>/dev/null || break
    dir="$(dirname "$dir")"
  done
}

# worktree_add_finish <path> <base>: records the result, bootstraps and
# prints the path as the last line of stdout.
worktree_add_finish() {
  local path created=true
  path="$(git_physical_dir "$1")"
  [ "$WT_RESUME" -eq 0 ] || created=false
  json_result_set path "$(json_str "$path")"
  json_result_set base "$(status_json_str "$2")"
  json_result_set created "$created"
  worktree_bootstrap "$path" "$2"
  printf '%s\n' "$path"
}

# worktree_bootstrap <path> <base>: submodules, then the repository hook
# (only when trusted), then the user hook. Each step reports ran, skipped,
# untrusted, failed or none in result.bootstrap. A failure keeps the
# worktree; running the same add again resumes (every step is idempotent).
worktree_bootstrap() {
  local path="$1" base="$2" user_hook
  user_hook="$(git config --get gitflow.worktreePostCreate 2>/dev/null)" || user_hook=''
  WT_BOOT_SUBMODULES=none
  WT_BOOT_REPO_HOOK=none
  WT_BOOT_USER_HOOK=none

  if [ "$WT_BOOTSTRAP" -eq 0 ]; then
    WT_BOOT_SUBMODULES=skipped
    [ -z "$GF_WORKTREE_POST_CREATE" ] || WT_BOOT_REPO_HOOK=skipped
    [ -z "$user_hook" ] || WT_BOOT_USER_HOOK=skipped
    worktree_bootstrap_record
    return 0
  fi

  case "$GF_WORKTREE_SUBMODULES" in
    never) WT_BOOT_SUBMODULES=skipped ;;
    always) worktree_submodules "$path" ;;
    auto) [ ! -f "${path}/.gitmodules" ] || worktree_submodules "$path" ;;
  esac

  if [ "$WT_HOOKS" -eq 0 ]; then
    [ -z "$GF_WORKTREE_POST_CREATE" ] || WT_BOOT_REPO_HOOK=skipped
    [ -z "$user_hook" ] || WT_BOOT_USER_HOOK=skipped
    worktree_bootstrap_record
    return 0
  fi

  if [ -n "$GF_WORKTREE_POST_CREATE" ]; then
    if worktree_trusted; then
      worktree_repo_hook "$path" "$base"
    else
      WT_BOOT_REPO_HOOK=untrusted
      warn "skipped the repository hook '${GF_WORKTREE_POST_CREATE}': this repository is not trusted; trust it with 'git config gitflow.trustHooks true' or pass --trust-hooks"
    fi
  fi

  if [ -n "$user_hook" ]; then
    printf 'Running the user hook (gitflow.worktreePostCreate)...\n' >&2
    if worktree_run_hook "$path" "$base" bash -c "$user_hook"; then
      WT_BOOT_USER_HOOK=ran
    else
      WT_BOOT_USER_HOOK=failed
      worktree_bootstrap_fail "$path" "the user hook (gitflow.worktreePostCreate) failed"
    fi
  fi
  worktree_bootstrap_record
}

worktree_bootstrap_record() {
  json_result_set bootstrap "$(json_obj \
    submodules "$(json_str "$WT_BOOT_SUBMODULES")" \
    repoHook "$(json_str "$WT_BOOT_REPO_HOOK")" \
    userHook "$(json_str "$WT_BOOT_USER_HOOK")")"
}

# worktree_bootstrap_fail <path> <message>: the worktree stays; the message
# says how to resume and how to remove it.
worktree_bootstrap_fail() {
  worktree_bootstrap_record
  die "$2; the worktree was kept at '$1'. Resume with 'gitflow worktree add ${WT_TYPE} ${WT_NAME}', or remove it with 'gitflow worktree remove ${WT_TYPE} ${WT_NAME} --force'"
}

# Checks out the gitlinks recorded on the worktree's branch.
worktree_submodules() {
  printf 'Updating submodules...\n' >&2
  if wt_in "$1" submodule update --init --recursive --quiet >&2; then
    WT_BOOT_SUBMODULES=ran
  else
    WT_BOOT_SUBMODULES=failed
    worktree_bootstrap_fail "$1" "the submodule update failed"
  fi
}

# Repository hooks are code from the branch, run only on explicit opt-in:
# --trust-hooks, or gitflow.trustHooks=true in the local or user config.
worktree_trusted() {
  [ "$WT_TRUST" -eq 1 ] || [ "$(git config --bool --get gitflow.trustHooks 2>/dev/null)" = true ]
}

# The hook path comes from the configuration and is resolved inside the new
# worktree. Git for Windows has no executable bit on disk: there the hook
# runs through bash.
worktree_repo_hook() {
  local path="$1" base="$2" hook
  hook="${path}/${GF_WORKTREE_POST_CREATE}"
  printf "Running the repository hook '%s'...\n" "$GF_WORKTREE_POST_CREATE" >&2
  if [ -f "$hook" ] && [ -x "$hook" ]; then
    worktree_run_hook "$path" "$base" "$hook" && WT_BOOT_REPO_HOOK=ran || WT_BOOT_REPO_HOOK=failed
  elif [ -f "$hook" ] && worktree_on_windows; then
    worktree_run_hook "$path" "$base" bash "$hook" && WT_BOOT_REPO_HOOK=ran || WT_BOOT_REPO_HOOK=failed
  else
    WT_BOOT_REPO_HOOK=failed
    worktree_bootstrap_fail "$path" "the repository hook '${hook}' is missing or not executable"
  fi
  [ "$WT_BOOT_REPO_HOOK" = ran ] ||
    worktree_bootstrap_fail "$path" "the repository hook '${GF_WORKTREE_POST_CREATE}' failed"
}

worktree_on_windows() {
  case "$(uname -s 2>/dev/null)" in
    MINGW* | MSYS* | CYGWIN*) return 0 ;;
  esac
  return 1
}

# worktree_run_hook <path> <base> <command...>: runs the command in the
# worktree with the documented environment; its output goes to stderr so
# stdout keeps only the path (or the JSON document).
worktree_run_hook() {
  local path="$1" base="$2"
  shift 2
  (
    unset GIT_DIR GIT_WORK_TREE
    cd "$path" || exit 1
    GITFLOW_WORKTREE_PATH="$path" \
      GITFLOW_BRANCH="${WT_TYPE}/${WT_NAME}" \
      GITFLOW_TYPE="$WT_TYPE" \
      GITFLOW_NAME="$WT_NAME" \
      GITFLOW_BASE="$base" \
      GITFLOW_LAYOUT="$WT_LAYOUT" \
      "$@"
  ) >&2
}

# worktree_remove [--force] [--delete-branch] [--offline] <type> <name>:
# removes the worktree of the branch only when nothing would be lost: no
# local changes and every commit integrated into the target branch (by
# ancestry or by an equivalent patch, so rebase merges count). --force skips
# both checks. Never deletes a remote branch.
worktree_remove() {
  local force=0 delete=0 offline=0 branch i path target here deleted=false
  local -a positional=()
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --force) force=1 ;;
      --delete-branch) delete=1 ;;
      --offline) offline=1 ;;
      -*) usage_error "$WT_REMOVE_USAGE" ;;
      *) positional+=("$1") ;;
    esac
    shift
  done
  worktree_parse_target "$WT_REMOVE_USAGE" ${positional[@]+"${positional[@]}"}
  branch="${WT_TYPE}/${WT_NAME}"
  json_result_set branch "$(json_str "$branch")"
  json_result_set branchDeleted false

  wt_prepare
  git_assert_remote
  wt_load_registry
  i="$(wt_find_branch "$branch")" || die "no worktree for '${branch}'"
  path="${WT_PATHS[i]}"
  json_result_set path "$(json_str "$path")"

  if [ "$WT_LAYOUT" = clone ] && [ "$i" -eq 0 ]; then
    die "'${path}' is the main worktree of the repository; it cannot be removed"
  fi
  if [ "${WT_LOCKED[i]}" -eq 1 ]; then
    die "'${path}' is locked${WT_LOCK_REASON[i]:+: ${WT_LOCK_REASON[i]}}"
  fi
  [ "${WT_PRUNABLE[i]}" -eq 0 ] ||
    die "'${path}' is a registered worktree whose directory is missing; run 'git worktree prune'"
  here="$(git_physical_dir .)"
  case "${here%/}/" in
    "${path%/}/"*) die "'${path}' contains the current directory; run the command from another directory" ;;
  esac

  if [ "$force" -eq 0 ]; then
    [ "$(wt_dirty "$path")" = false ] ||
      die "'${path}' has uncommitted or untracked changes; commit them or use --force"
    if [ "$offline" -eq 1 ]; then
      warn "--offline: checking integration against the remote-tracking refs as they are"
    else
      git_fetch
    fi
    target="$(git_remote_name)/${GF_DEVELOP_BRANCH}"
    case "$WT_TYPE" in
      release | hotfix) target="$(git_remote_name)/${GF_MAIN_BRANCH}" ;;
    esac
    git rev-parse --verify --quiet "refs/remotes/${target}" >/dev/null ||
      die "branch '${target}' not found; cannot check whether '${branch}' is integrated"
    worktree_integrated "$branch" "$target" ||
      die "'${branch}' has commits not integrated into '${target}'; use --force to remove it anyway"
  fi

  # The checks above stand for git's own: --force also lets git remove a
  # worktree with initialized submodules, which it refuses otherwise.
  git worktree remove --force "$path" || die "could not remove the worktree '${path}'"
  worktree_prune_parents "$path"
  if [ "$delete" -eq 1 ]; then
    git branch --quiet -D "$branch" || die "could not delete the branch '${branch}'"
    deleted=true
    json_result_set branchDeleted true
  fi

  if [ "$deleted" = true ]; then
    printf "Removed the worktree '%s' and deleted the branch '%s'.\n" "$path" "$branch" >&2
  else
    printf "Removed the worktree '%s'.\n" "$path" >&2
  fi
}

# worktree_integrated <branch> <target>: every commit of <branch> is in
# <target>, or an equivalent patch is (git cherry).
worktree_integrated() {
  local line
  git merge-base --is-ancestor "$1" "$2" && return 0
  while IFS= read -r line; do
    case "$line" in
      '+'*) return 1 ;;
    esac
  done <<EOF_CHERRY
$(git cherry "$2" "$1")
EOF_CHERRY
}
