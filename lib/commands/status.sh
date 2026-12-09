# shellcheck shell=bash
# gitflow status [--fetch]: read-only report of where the repository is in
# the flow. Reads local refs only unless --fetch is given. A value that
# cannot be computed is reported as unknown (null in JSON) with a warning,
# and the command still succeeds.

STATUS_USAGE="usage: gitflow status [--fetch]"

cmd_status() {
  local fetch=0
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --fetch) fetch=1 ;;
      *) usage_error "$STATUS_USAGE" ;;
    esac
    shift
  done

  [ "$(git rev-parse --is-inside-work-tree 2>/dev/null)" = "true" ] || die "not inside a git work tree"
  # Editors run status on every change: never take the index lock to
  # refresh it, so a concurrent git command cannot fail on index.lock.
  export GIT_OPTIONAL_LOCKS=0
  config_load
  if [ "$fetch" -eq 1 ]; then
    git_assert_remote
    git_fetch
  fi

  STATUS_TMPDIR="$(mktemp -d "${TMPDIR:-/tmp}/gitflow-status.XXXXXX")" ||
    die "cannot create a temporary directory"
  STATUS_WARNED=''
  status_collect
  rm -rf "$STATUS_TMPDIR"

  if json_enabled; then
    status_record_json
  else
    status_print
  fi
}

# status_run <function> [args...]: runs the function in a subshell outside
# JSON mode, with errexit on as in a normal command run. Sets STATUS_RC to
# its exit status, STATUS_OUT to its stdout and STATUS_ERROR to the last
# error message it printed. Always returns 0: called from an if or ||
# condition, errexit would be ignored inside the function too, so callers
# test STATUS_RC instead.
status_run() {
  local errexit=0 line
  case "$-" in
    *e*) errexit=1 ;;
  esac
  set +e
  (
    set -e
    unset GF_JSON_DIR
    "$@"
  ) >"${STATUS_TMPDIR}/out" 2>"${STATUS_TMPDIR}/err"
  STATUS_RC=$?
  [ "$errexit" -eq 0 ] || set -e

  STATUS_OUT="$(cat "${STATUS_TMPDIR}/out")"
  STATUS_ERROR=''
  STATUS_MESSAGES=''
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in
      'gitflow: error: '*)
        STATUS_ERROR="${line#gitflow: error: }"
        STATUS_MESSAGES="${STATUS_MESSAGES}${STATUS_ERROR}"$'\n'
        ;;
      'gitflow: warning: '*) STATUS_MESSAGES="${STATUS_MESSAGES}${line#gitflow: warning: }"$'\n' ;;
    esac
  done <"${STATUS_TMPDIR}/err"
}

# status_try <function> [args...]: like status_run, but every error and
# warning becomes a warning of the status command, each reported once.
status_try() {
  local message
  status_run "$@"
  while IFS= read -r message; do
    [ -n "$message" ] || continue
    case "$STATUS_WARNED" in
      *$'\n'"${message}"$'\n'*) continue ;;
    esac
    STATUS_WARNED="${STATUS_WARNED:-$'\n'}${message}"$'\n'
    warn "$message"
  done <<EOF_MESSAGES
$STATUS_MESSAGES
EOF_MESSAGES
}

# Fills the STATUS_* globals read by status_print and status_record_json.
status_collect() {
  local remote
  remote="$(git_remote_name)"

  STATUS_CLI_VERSION="$(cat "${GITFLOW_ROOT}/VERSION")"
  STATUS_REPO_ROOT="$(git rev-parse --show-toplevel)"
  STATUS_GIT_DIR="$(git rev-parse --absolute-git-dir)"
  STATUS_GIT_COMMON_DIR="$(git_physical_dir "$(git rev-parse --git-common-dir)")"
  wt_discover
  wt_load_registry
  STATUS_WORKTREE_COUNT="$(wt_worktree_count)"
  STATUS_BRANCH="$(git_current_branch)" || STATUS_BRANCH=''
  STATUS_BRANCH_TYPE="$(status_branch_type "$STATUS_BRANCH")"
  STATUS_OPERATION="$(git_operation_in_progress)"
  STATUS_CLEAN=true
  [ -z "$(git status --porcelain)" ] || STATUS_CLEAN=false

  STATUS_VERSION=''
  STATUS_VERSION_FILE=''
  STATUS_ADAPTER=''
  status_try status_version
  if [ "$STATUS_RC" -eq 0 ]; then
    IFS=$'\t' read -r STATUS_VERSION STATUS_VERSION_FILE STATUS_ADAPTER <<EOF_VERSION
$STATUS_OUT
EOF_VERSION
  fi

  STATUS_REMOTE_URL=''
  STATUS_REMOTE_WEB_URL=''
  STATUS_HAS_REMOTE=0
  status_try git_assert_remote
  if [ "$STATUS_RC" -eq 0 ]; then
    STATUS_HAS_REMOTE=1
    STATUS_REMOTE_URL="$(git remote get-url "$remote" 2>/dev/null)" || STATUS_REMOTE_URL=''
    STATUS_REMOTE_WEB_URL="$(git_remote_web_url)"
  fi

  status_try sync_open_release
  STATUS_OPEN_RELEASE="$(status_value)"
  STATUS_OPEN_HOTFIXES="$(status_open_hotfixes)"

  status_try status_next minor "$GF_DEVELOP_BRANCH"
  STATUS_NEXT_RELEASE="$(status_value)"
  STATUS_NEXT_RELEASE_ERROR="$STATUS_ERROR"
  status_try status_next major "$GF_DEVELOP_BRANCH"
  STATUS_NEXT_MAJOR="$(status_value)"
  status_try status_next patch "$GF_MAIN_BRANCH"
  STATUS_NEXT_HOTFIX="$(status_value)"
  STATUS_NEXT_HOTFIX_ERROR="$STATUS_ERROR"

  status_collect_actions

  STATUS_GH_INSTALLED=false
  STATUS_GH_AUTHENTICATED=false
  if command -v gh >/dev/null 2>&1; then
    STATUS_GH_INSTALLED=true
    if pr_gh auth status >/dev/null 2>&1; then
      STATUS_GH_AUTHENTICATED=true
    fi
  fi
}

# Each hint runs the checks of its command, in the same order and with the
# same messages, minus the fetch; the commands check again when they run.
STATUS_ACTIONS="startWork startRelease startHotfix finish sync tag"

status_collect_actions() {
  status_hint startWork status_can_start_work
  status_hint startRelease status_can_start_release
  [ -n "$STATUS_HINT_REASON_startRelease" ] || [ -n "$STATUS_NEXT_RELEASE" ] ||
    status_hint_set startRelease "${STATUS_NEXT_RELEASE_ERROR:-the next release version is unknown}"
  status_hint startHotfix status_can_start_hotfix
  [ -n "$STATUS_HINT_REASON_startHotfix" ] || [ -n "$STATUS_NEXT_HOTFIX" ] ||
    status_hint_set startHotfix "${STATUS_NEXT_HOTFIX_ERROR:-the next hotfix version is unknown}"
  status_hint finish status_can_finish
  status_hint sync status_can_sync
  status_hint tag status_can_tag
}

# status_hint <action> <predicate>: STATUS_HINT_REASON_<action> is empty when
# the action is available, else the reason it is not.
status_hint() {
  local reason=''
  status_run "$2"
  if [ "$STATUS_RC" -ne 0 ]; then
    reason="${STATUS_ERROR:-the checks of this command failed}"
  fi
  status_hint_set "$1" "$reason"
}

status_hint_set() {
  printf -v "STATUS_HINT_REASON_$1" '%s' "$2"
}

# Prints the reason recorded for an action (empty when available).
status_hint_reason() {
  local var="STATUS_HINT_REASON_$1"
  printf '%s' "${!var-}"
}

status_can_start_work() {
  git_assert_repo
  git_assert_remote
  git_assert_clean
  start_require_remote_branch "$GF_DEVELOP_BRANCH"
}

status_can_start_release() {
  status_can_start_work
  start_assert_no_open_release
}

status_can_start_hotfix() {
  git_assert_repo
  git_assert_remote
  git_assert_clean
  start_require_remote_branch "$GF_MAIN_BRANCH"
}

status_can_finish() {
  git_assert_repo
  git_assert_remote
  git_assert_clean
  finish_assert_branch "$(git_current_branch)"
}

status_can_sync() {
  local remote target
  git_assert_repo
  git_assert_remote
  remote="$(git_remote_name)"
  git_remote_branch_exists "$GF_MAIN_BRANCH" ||
    die "branch '${remote}/${GF_MAIN_BRANCH}' not found on '${remote}'"
  target="$(sync_target)"
  [ "$(git rev-list --count "${remote}/${target}..${remote}/${GF_MAIN_BRANCH}")" -ne 0 ] ||
    die "nothing to sync: '${target}' already contains '${GF_MAIN_BRANCH}'"
}

status_can_tag() {
  local version
  git_assert_repo
  git_assert_remote
  tag_assert_main_branch
  adapter_detect
  version="$(tag_committed_version)"
  tag_exists_on "${GF_TAG_PREFIX}${version}" "$(git rev-parse HEAD)" || true
}

# The output of the last status_run, or nothing when it failed.
status_value() {
  [ "$STATUS_RC" -ne 0 ] || printf '%s\n' "$STATUS_OUT"
}

# Same branch patterns as finish; detached when HEAD is not on a branch.
status_branch_type() {
  local branch="$1"
  if [ -z "$branch" ]; then
    printf 'detached\n'
    return 0
  fi
  case "$branch" in
    "$GF_MAIN_BRANCH") printf 'main\n' ;;
    "$GF_DEVELOP_BRANCH") printf 'develop\n' ;;
    feat/?* | bugfix/?* | chore/?* | docs/?*) printf '%s\n' "${branch%%/*}" ;;
    release/* | hotfix/*)
      if finish_branch_version "$branch" >/dev/null; then
        printf '%s\n' "${branch%%/*}"
      else
        printf 'other\n'
      fi
      ;;
    *) printf 'other\n' ;;
  esac
}

# Prints "<version> TAB <file> TAB <adapter>" from the working tree.
status_version() {
  local version
  adapter_detect
  version="$(adapter_get "$GF_ADAPTER_FILE")" || exit 1
  printf '%s\t%s\t%s\n' "$version" "$GF_ADAPTER_FILE" "$GF_ADAPTER"
}

# status_next <major|minor|patch> <base branch>: the version start would use.
status_next() {
  start_require_remote_branch "$2"
  resolve_next "$1" "$(git_remote_name)/$2"
}

status_open_hotfixes() {
  local branch
  while IFS= read -r branch; do
    [ -n "$branch" ] || continue
    if semver_valid "${branch#hotfix/}"; then
      printf '%s\n' "$branch"
    fi
  done <<EOF_BRANCHES
$(git_remote_branches 'hotfix/*')
EOF_BRANCHES
}

# Prints a JSON string, or null for an empty value.
status_json_str() {
  if [ -n "$1" ]; then
    json_str "$1"
  else
    json_null
  fi
}

status_record_json() {
  local version=null remote=null hotfixes='' branch
  if [ -n "$STATUS_VERSION" ]; then
    version="$(json_obj current "$(json_str "$STATUS_VERSION")" \
      file "$(json_str "$STATUS_VERSION_FILE")" adapter "$(json_str "$STATUS_ADAPTER")")"
  fi
  if [ "$STATUS_HAS_REMOTE" -eq 1 ]; then
    remote="$(json_obj name "$(json_str "$(git_remote_name)")" \
      url "$(status_json_str "$STATUS_REMOTE_URL")" \
      webUrl "$(status_json_str "$STATUS_REMOTE_WEB_URL")")"
  fi
  while IFS= read -r branch; do
    [ -z "$branch" ] || hotfixes="${hotfixes:+${hotfixes},}$(json_str "$branch")"
  done <<EOF_BRANCHES
$STATUS_OPEN_HOTFIXES
EOF_BRANCHES

  json_result_set cliVersion "$(json_str "$STATUS_CLI_VERSION")"
  json_result_set repoRoot "$(json_str "$STATUS_REPO_ROOT")"
  json_result_set gitDir "$(json_str "$STATUS_GIT_DIR")"
  json_result_set gitCommonDir "$(json_str "$STATUS_GIT_COMMON_DIR")"
  json_result_set layout "$(wt_layout_json)"
  json_result_set branch "$(status_json_str "$STATUS_BRANCH")"
  json_result_set branchType "$(json_str "$STATUS_BRANCH_TYPE")"
  json_result_set operation "$(status_json_str "$STATUS_OPERATION")"
  json_result_set clean "$STATUS_CLEAN"
  json_result_set config "$(json_obj \
    mainBranch "$(json_str "$GF_MAIN_BRANCH")" \
    developBranch "$(json_str "$GF_DEVELOP_BRANCH")" \
    remote "$(json_str "$(git_remote_name)")" \
    tagPrefix "$(json_str "$GF_TAG_PREFIX")")"
  json_result_set version "$version"
  json_result_set openRelease "$(status_json_str "$STATUS_OPEN_RELEASE")"
  json_result_set openHotfixes "[${hotfixes}]"
  json_result_set next "$(json_obj \
    release "$(status_json_str "$STATUS_NEXT_RELEASE")" \
    majorRelease "$(status_json_str "$STATUS_NEXT_MAJOR")" \
    hotfix "$(status_json_str "$STATUS_NEXT_HOTFIX")")"
  json_result_set remote "$remote"
  json_result_set gh "$(json_obj installed "$STATUS_GH_INSTALLED" authenticated "$STATUS_GH_AUTHENTICATED")"

  local action reason available actions=''
  for action in $STATUS_ACTIONS; do
    reason="$(status_hint_reason "$action")"
    available=true
    [ -z "$reason" ] || available=false
    actions="${actions:+${actions},}$(json_str "$action"):$(json_obj \
      available "$available" reason "$(status_json_str "$reason")")"
  done
  json_result_set actions "{${actions}}"
}

# status_line <label> <value>: "-" stands for an unknown or empty value.
status_line() {
  printf '%-15s %s\n' "$1:" "${2:--}"
}

status_print() {
  local branch='' version='' next='' remote='' gh='not installed' tree=clean hotfixes=''
  local hotfix

  if [ -n "$STATUS_BRANCH" ]; then
    branch="${STATUS_BRANCH} (${STATUS_BRANCH_TYPE})"
  else
    branch="(detached HEAD)"
  fi
  [ "$STATUS_CLEAN" = true ] || tree="uncommitted or untracked changes"
  if [ -n "$STATUS_VERSION" ]; then
    version="${STATUS_VERSION} (${STATUS_VERSION_FILE}, ${STATUS_ADAPTER} adapter)"
  fi
  if [ -n "$STATUS_NEXT_RELEASE" ]; then
    next="$STATUS_NEXT_RELEASE"
    [ -z "$STATUS_NEXT_MAJOR" ] || next="${next} (major: ${STATUS_NEXT_MAJOR})"
  fi
  while IFS= read -r hotfix; do
    [ -z "$hotfix" ] || hotfixes="${hotfixes:+${hotfixes}, }${hotfix}"
  done <<EOF_BRANCHES
$STATUS_OPEN_HOTFIXES
EOF_BRANCHES
  if [ "$STATUS_HAS_REMOTE" -eq 1 ]; then
    remote="$(git_remote_name)${STATUS_REMOTE_URL:+ (${STATUS_REMOTE_URL})}"
  fi
  if [ "$STATUS_GH_INSTALLED" = true ]; then
    gh="installed, not authenticated"
    [ "$STATUS_GH_AUTHENTICATED" = false ] || gh="installed, authenticated"
  fi

  status_line "Repository" "$STATUS_REPO_ROOT"
  if [ "$WT_LAYOUT" = container ] || [ "$STATUS_WORKTREE_COUNT" -gt 1 ]; then
    local noun=worktrees
    [ "$STATUS_WORKTREE_COUNT" -ne 1 ] || noun=worktree
    status_line "Layout" "${WT_LAYOUT}, ${STATUS_WORKTREE_COUNT} ${noun} ($(wt_root))"
  fi
  status_line "Branch" "$branch"
  status_line "Operation" "$STATUS_OPERATION"
  status_line "Working tree" "$tree"
  status_line "Version" "$version"
  status_line "Open release" "$STATUS_OPEN_RELEASE"
  status_line "Open hotfixes" "$hotfixes"
  status_line "Next release" "$next"
  status_line "Next hotfix" "$STATUS_NEXT_HOTFIX"
  status_line "Remote" "$remote"
  status_line "GitHub CLI" "$gh"
  status_line "Toolkit" "$STATUS_CLI_VERSION"

  local action reason
  printf 'Actions:\n'
  for action in $STATUS_ACTIONS; do
    reason="$(status_hint_reason "$action")"
    printf '  %-14s %s\n' "$(status_action_label "$action")" "${reason:+unavailable: }${reason:-available}"
  done
}

status_action_label() {
  case "$1" in
    startWork) printf 'start work' ;;
    startRelease) printf 'start release' ;;
    startHotfix) printf 'start hotfix' ;;
    *) printf '%s' "$1" ;;
  esac
}
