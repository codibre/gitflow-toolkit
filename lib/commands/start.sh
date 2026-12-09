# shellcheck shell=bash
# gitflow start <type> [args]

START_TYPES="feat, bugfix, chore, docs, release, hotfix"
START_RELEASE_USAGE="usage: gitflow start release [--major | --version X.Y.Z]"

cmd_start() {
  [ "$#" -gt 0 ] || usage_error "missing type; accepted types: ${START_TYPES}"

  local type="$1"
  shift
  case "$type" in
    feat | bugfix | chore | docs)
      [ "$#" -eq 1 ] || usage_error "usage: gitflow start ${type} <name>"
      start_work_branch "$type" "$1"
      ;;
    release) start_release "$@" ;;
    hotfix)
      [ "$#" -eq 0 ] || usage_error "usage: gitflow start hotfix"
      start_hotfix
      ;;
    *) usage_error "unknown type '${type}'; accepted types: ${START_TYPES}" ;;
  esac
}

start_valid_name() {
  local type="$1" name="$2"
  local name_re='^[a-z0-9][a-z0-9._-]*$'
  [[ "$name" =~ $name_re ]] || return 1
  git check-ref-format --branch "${type}/${name}" >/dev/null 2>&1
}

# Every check that must pass before start reads refs: config, repository
# state, remote and a fresh fetch.
start_preflight() {
  config_load
  git_assert_repo
  git_assert_remote
  git_assert_clean
  git_fetch
}

start_require_remote_branch() {
  local remote
  remote="$(git_remote_name)"
  git_remote_branch_exists "$1" ||
    die "branch '${remote}/${1}' not found; create '${1}' on '${remote}' first"
}

start_work_branch() {
  local type="$1" name="$2"
  local branch="${type}/${name}"

  start_valid_name "$type" "$name" ||
    usage_error "invalid name '${name}': must match ^[a-z0-9][a-z0-9._-]*\$ and be a valid git branch name"
  start_result_branch "$branch" "$type"

  start_preflight
  start_require_remote_branch "$GF_DEVELOP_BRANCH"

  local remote base
  remote="$(git_remote_name)"
  base="${remote}/${GF_DEVELOP_BRANCH}"
  json_result_set base "$(json_str "$base")"
  ! git_local_branch_exists "$branch" || die "branch '${branch}' already exists locally"
  ! git_remote_branch_exists "$branch" || die "branch '${branch}' already exists on '${remote}'"

  git_create_branch "$branch" "$base"
  json_result_set pushed false
  info "Switched to a new branch '${branch}' from '${base}'"
}

# An invalid --version value exits 1, as resolve_next would, but before any
# git work happens.
start_release() {
  local bump=minor explicit='' major=0 version=0

  while [ "$#" -gt 0 ]; do
    case "$1" in
      --major)
        [ "$major" -eq 0 ] || usage_error "$START_RELEASE_USAGE"
        major=1
        bump=major
        ;;
      --version)
        if [ "$version" -eq 1 ] || [ "$#" -lt 2 ]; then
          usage_error "$START_RELEASE_USAGE"
        fi
        version=1
        explicit="$2"
        shift
        ;;
      *) usage_error "$START_RELEASE_USAGE" ;;
    esac
    shift
  done
  if [ "$major" -eq 1 ] && [ "$version" -eq 1 ]; then
    usage_error "--major and --version are mutually exclusive"
  fi
  [ "$version" -eq 0 ] || semver_require "$explicit"

  start_preflight
  start_require_remote_branch "$GF_DEVELOP_BRANCH"
  start_assert_no_open_release
  start_versioned_branch release "$GF_DEVELOP_BRANCH" "$bump" "$explicit"
}

# Hotfixes may coexist with an open release and with other hotfixes.
start_hotfix() {
  start_preflight
  start_require_remote_branch "$GF_MAIN_BRANCH"
  start_versioned_branch hotfix "$GF_MAIN_BRANCH" patch
}

start_assert_no_open_release() {
  local name open=''
  while IFS= read -r name; do
    [ -n "$name" ] || continue
    open="${open:+${open}, }${name}"
  done <<EOF
$(git_remote_branches 'release/*')
EOF
  [ -z "$open" ] ||
    die "a release is already open on '$(git_remote_name)': ${open}; finish it before starting another"
}

# start_versioned_branch <release|hotfix> <base branch> <bump> [explicit]:
# creates <type>/<next> from the remote base, commits the version bump and
# pushes it. Failures before the push leave the repo on the original branch.
start_versioned_branch() {
  local type="$1" original remote

  start_versioned_resolve "$@"
  remote="$(git_remote_name)"
  original="$(git_current_branch)"
  git_create_branch "$START_BRANCH" "$START_BASE"
  start_versioned_publish "$type" "gitflow start ${type}" start_abandon_branch "$original" "$START_BRANCH"

  info "Created '${START_BRANCH}' from '${START_BASE}' with version ${START_VERSION} and pushed it to '${remote}'."
  case "$type" in
    release) info "When the release is ready, run 'gitflow finish'." ;;
    hotfix) info "When the fix is ready, run 'gitflow finish'." ;;
  esac
}

# start_versioned_resolve <release|hotfix> <base branch> <bump> [explicit]:
# sets START_BASE (remote-tracking base), START_VERSION and START_BRANCH, and
# records them in the JSON result. Fails if the branch exists locally.
start_versioned_resolve() {
  local type="$1" base_branch="$2" bump="$3" explicit="${4-}"

  START_BASE="$(git_remote_name)/${base_branch}"
  adapter_detect
  START_VERSION="$(resolve_next "$bump" "$START_BASE" ${explicit:+"$explicit"})"
  START_BRANCH="${type}/${START_VERSION}"
  start_result_branch "$START_BRANCH" "$type"
  json_result_set base "$(json_str "$START_BASE")"
  json_result_set version "$(json_str "$START_VERSION")"
  json_result_set pushed false
  ! git_local_branch_exists "$START_BRANCH" || die "branch '${START_BRANCH}' already exists locally"
}

# start_versioned_publish <type> <rerun command> <rollback> [args...]: in a
# work tree on START_BRANCH, commits the version bump and pushes the branch.
# Runs the rollback command when a step before the push fails, or when a
# hotfix push lost the race for its version; a failed push keeps the branch.
start_versioned_publish() {
  local type="$1" rerun="$2" remote paths path
  local -a touched=()
  shift 2
  remote="$(git_remote_name)"

  if ! paths="$(adapter_set "$GF_ADAPTER_FILE" "$START_VERSION")"; then
    "$@"
    exit 1
  fi
  while IFS= read -r path; do
    [ -z "$path" ] || touched+=("$path")
  done <<EOF
$paths
EOF
  if ! git_commit_paths "chore(release): bump version to ${START_VERSION}" ${touched[@]+"${touched[@]}"}; then
    "$@"
    die "could not commit the version bump on '${START_BRANCH}'"
  fi
  ! json_enabled || json_result_set commit "$(json_str "$(git rev-parse HEAD)")"

  if ! git_push_new "$START_BRANCH"; then
    if [ "$type" = hotfix ] && start_remote_has_branch "$START_BRANCH"; then
      "$@"
      die "'${START_BRANCH}' was created on '${remote}' meanwhile; run '${rerun}' again"
    fi
    die "could not push '${START_BRANCH}' to '${remote}'; the branch was kept locally, push it with 'git push -u ${remote} ${START_BRANCH}'"
  fi
  json_result_set pushed true
}

start_result_branch() {
  json_result_set branch "$(json_str "$1")"
  json_result_set type "$(json_str "$2")"
}

# Asks the remote itself: the fetched refs predate the rejected push.
start_remote_has_branch() {
  git ls-remote --exit-code --heads "$(git_remote_name)" "refs/heads/$1" >/dev/null 2>&1
}

# The tree was clean before the branch was created, so a hard reset only
# discards what start itself wrote.
start_abandon_branch() {
  local original="$1" branch="$2"
  git reset --hard --quiet
  git switch --quiet "$original"
  git branch --quiet -D "$branch"
}
