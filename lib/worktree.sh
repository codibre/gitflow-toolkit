# shellcheck shell=bash
# shellcheck disable=SC2034  # WT_* globals are read by the sourcing caller
# Worktree layouts, the worktree registry and worktree paths, shared by
# `gitflow worktree` and `gitflow status`.
#
# Layouts: a *container* is a bare repository (any name, usually .bare)
# whose parent directory holds the worktrees; a *clone* is a normal
# repository whose extra worktrees live, by default, in the sibling
# directory <clone>.worktrees.

# wt_discover: finds the repository from the current directory, which may be
# a work tree or a container directory (or a directory below one that is not
# a work tree). Sets:
#   WT_COMMON_DIR     physical path of the shared git directory
#   WT_LAYOUT         container | clone
#   WT_IN_WORKTREE    1 inside a work tree, 0 in a container directory
#   WT_ANCHOR         container directory | parent of the main worktree
#   WT_MAIN_WORKTREE  the main worktree of a clone, empty for a container
# Outside a work tree GIT_DIR is exported, so every later git command
# addresses the bare repository explicitly (safe.bareRepository=explicit).
wt_discover() {
  if [ "$(git rev-parse --is-inside-work-tree 2>/dev/null)" = true ]; then
    WT_IN_WORKTREE=1
    WT_COMMON_DIR="$(git_physical_dir "$(git rev-parse --git-common-dir)")"
  else
    WT_IN_WORKTREE=0
    WT_COMMON_DIR="$(wt_find_container)" || die "not inside a git work tree"
    GIT_DIR="$WT_COMMON_DIR"
    export GIT_DIR
  fi

  if wt_is_bare "$WT_COMMON_DIR"; then
    WT_LAYOUT=container
    WT_MAIN_WORKTREE=
    WT_ANCHOR="$(dirname "$WT_COMMON_DIR")"
  else
    WT_LAYOUT=clone
    WT_MAIN_WORKTREE="$(wt_main_worktree)"
    WT_ANCHOR="$(dirname "$WT_MAIN_WORKTREE")"
  fi
}

# wt_prepare: wt_discover, then the configuration of the current worktree,
# or of the develop branch from a container directory.
wt_prepare() {
  wt_discover
  if [ "$WT_IN_WORKTREE" -eq 1 ]; then
    config_load
  else
    config_load_ref "$WT_COMMON_DIR"
  fi
}

wt_is_bare() {
  [ "$(git config --file "$1/config" --bool core.bare 2>/dev/null)" = true ]
}

# Prints the git directory of the nearest container at or above the current
# directory: a .bare directory, or a .git file or directory, that is a bare
# repository. Stops below GIT_CEILING_DIRECTORIES, as git discovery does.
wt_find_container() {
  local dir parent candidate resolved
  dir="$(pwd -P)"
  while :; do
    for candidate in "${dir%/}/.bare" "${dir%/}/.git"; do
      [ -e "$candidate" ] || continue
      resolved="$(git --git-dir="$candidate" rev-parse --absolute-git-dir 2>/dev/null)" || continue
      if wt_is_bare "$resolved"; then
        git_physical_dir "$resolved"
        return 0
      fi
    done
    parent="$(dirname "$dir")"
    [ "$parent" != "$dir" ] || return 1
    ! wt_is_ceiling "$parent" || return 1
    dir="$parent"
  done
}

wt_is_ceiling() {
  local ceiling
  local IFS=:
  for ceiling in ${GIT_CEILING_DIRECTORIES-}; do
    [ -n "$ceiling" ] || continue
    [ "${ceiling%/}" != "${1%/}" ] || return 0
  done
  return 1
}

# The first record of `git worktree list` is the main worktree.
wt_main_worktree() {
  local line
  line="$(git worktree list --porcelain | sed -n '1p')"
  line="${line#worktree }"
  if [ -d "$line" ]; then
    git_physical_dir "$line"
  else
    printf '%s\n' "$line"
  fi
}

# The directory under which worktree_path is expanded.
wt_root() {
  if [ -n "${GF_WORKTREE_ROOT-}" ]; then
    wt_join "$WT_ANCHOR" "$GF_WORKTREE_ROOT"
  elif [ "$WT_LAYOUT" = container ]; then
    printf '%s\n' "$WT_ANCHOR"
  else
    printf '%s/%s.worktrees\n' "${WT_ANCHOR%/}" "$(basename "$WT_MAIN_WORKTREE")"
  fi
}

# wt_join <base> <relative>: appends the relative path, dropping empty and
# '.' segments (configuration already rejects '..').
wt_join() {
  local out="${1%/}" segment
  local IFS=/
  for segment in $2; do
    case "$segment" in
      '' | .) ;;
      *) out="${out}/${segment}" ;;
    esac
  done
  printf '%s\n' "$out"
}

# wt_expand <template> <type> <name>: replaces {type}, {name} and {branch}
# (configuration already rejects any other placeholder).
wt_expand() {
  local rest="$1" out='' key
  while :; do
    case "$rest" in
      *'{'*) ;;
      *) break ;;
    esac
    out="${out}${rest%%'{'*}"
    rest="${rest#*'{'}"
    key="${rest%%'}'*}"
    rest="${rest#*'}'}"
    case "$key" in
      type) out="${out}$2" ;;
      name) out="${out}$3" ;;
      branch) out="${out}$2/$3" ;;
    esac
  done
  printf '%s\n' "${out}${rest}"
}

# wt_target_path <type> <name>: where the worktree of <type>/<name> goes.
wt_target_path() {
  wt_join "$(wt_root)" "$(wt_expand "$GF_WORKTREE_PATH" "$1" "$2")"
}

# wt_load_registry: reads `git worktree list --porcelain` into parallel
# arrays indexed from 0 to WT_COUNT - 1. Paths of existing directories are
# physical; a missing directory marks the worktree prunable (the prunable
# attribute itself needs git 2.31). Paths with newlines are not supported.
wt_load_registry() {
  local listing line i=-1
  WT_COUNT=0
  WT_PATHS=()
  WT_BRANCHES=()
  WT_HEADS=()
  WT_BARE=()
  WT_DETACHED=()
  WT_LOCKED=()
  WT_LOCK_REASON=()
  WT_PRUNABLE=()

  listing="$(git worktree list --porcelain)" || die "could not list the worktrees"
  while IFS= read -r line; do
    case "$line" in
      'worktree '*)
        i=$((i + 1))
        WT_PATHS[i]="${line#worktree }"
        WT_BRANCHES[i]=''
        WT_HEADS[i]=''
        WT_BARE[i]=0
        WT_DETACHED[i]=0
        WT_LOCKED[i]=0
        WT_LOCK_REASON[i]=''
        WT_PRUNABLE[i]=0
        ;;
      'HEAD '*) WT_HEADS[i]="${line#HEAD }" ;;
      'branch refs/heads/'*) WT_BRANCHES[i]="${line#branch refs/heads/}" ;;
      detached) WT_DETACHED[i]=1 ;;
      bare) WT_BARE[i]=1 ;;
      locked) WT_LOCKED[i]=1 ;;
      'locked '*)
        WT_LOCKED[i]=1
        WT_LOCK_REASON[i]="${line#locked }"
        ;;
      prunable | 'prunable '*) WT_PRUNABLE[i]=1 ;;
    esac
  done <<EOF_LISTING
$listing
EOF_LISTING
  WT_COUNT=$((i + 1))

  for ((i = 0; i < WT_COUNT; i++)); do
    [ "${WT_BARE[i]}" -eq 0 ] || continue
    if [ -d "${WT_PATHS[i]}" ]; then
      WT_PATHS[i]="$(git_physical_dir "${WT_PATHS[i]}")"
    else
      WT_PRUNABLE[i]=1
    fi
  done
}

# Number of worktrees, without the bare repository of a container.
wt_worktree_count() {
  local i count=0
  for ((i = 0; i < WT_COUNT; i++)); do
    [ "${WT_BARE[i]}" -eq 1 ] || count=$((count + 1))
  done
  printf '%s\n' "$count"
}

# wt_find_branch <branch>: prints the index of the worktree on <branch>.
wt_find_branch() {
  local i
  for ((i = 0; i < WT_COUNT; i++)); do
    if [ "${WT_BARE[i]}" -eq 0 ] && [ "${WT_BRANCHES[i]}" = "$1" ]; then
      printf '%s\n' "$i"
      return 0
    fi
  done
  return 1
}

# wt_find_path <path>: prints the index of the worktree at <path>.
wt_find_path() {
  local i
  for ((i = 0; i < WT_COUNT; i++)); do
    if [ "${WT_BARE[i]}" -eq 0 ] && [ "${WT_PATHS[i]}" = "$1" ]; then
      printf '%s\n' "$i"
      return 0
    fi
  done
  return 1
}

# wt_find_parent <path>: prints the index of the worktree containing <path>.
wt_find_parent() {
  local i
  for ((i = 0; i < WT_COUNT; i++)); do
    [ "${WT_BARE[i]}" -eq 0 ] || continue
    case "$1/" in
      "${WT_PATHS[i]%/}/"*)
        printf '%s\n' "$i"
        return 0
        ;;
    esac
  done
  return 1
}

# wt_in <path> <git args...>: runs git inside another worktree, without the
# GIT_DIR exported for a container directory.
wt_in() {
  local path="$1"
  shift
  (
    unset GIT_DIR GIT_WORK_TREE
    cd "$path" && git "$@"
  )
}

# wt_dirty <path>: prints true, false, or nothing when the state is unknown.
wt_dirty() {
  local changes
  changes="$(GIT_OPTIONAL_LOCKS=0 wt_in "$1" status --porcelain 2>/dev/null)" || return 0
  if [ -n "$changes" ]; then
    printf 'true\n'
  else
    printf 'false\n'
  fi
}

# The layout as a JSON object (after wt_discover, config and registry).
wt_layout_json() {
  local container=''
  [ "$WT_LAYOUT" != container ] || container="$(json_str "$WT_ANCHOR")"
  json_obj kind "$(json_str "$WT_LAYOUT")" \
    commonDir "$(json_str "$WT_COMMON_DIR")" \
    worktreeRoot "$(json_str "$(wt_root)")" \
    worktreeCount "$(json_num "$(wt_worktree_count)")" \
    ${container:+containerDir "$container"}
}
