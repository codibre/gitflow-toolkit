#!/usr/bin/env bats
# Full release and hotfix cycle through the real CLI. The gh stub only records
# pull requests; the merges a human would do on the host are simulated with
# plain git in a second clone ("host"), following docs/merge-policy.md.

load helpers/common

setup() {
  common_setup
  create_scenario
  export GH_STUB_LOG="${BATS_TEST_TMPDIR}/gh.log"
  STUB_BIN="${BATS_TEST_TMPDIR}/stub-bin"
  mkdir -p "$STUB_BIN"
  ln -s "${GITFLOW_ROOT}/test/helpers/gh-stub" "${STUB_BIN}/gh"
  export PATH="${STUB_BIN}:${PATH}"
  HOST_CLONE="${BATS_TEST_TMPDIR}/host"
}

version_files() {
  case "$ADAPTER" in
    node) printf '%s\n' package.json package-lock.json ;;
    python) printf '%s\n' pyproject.toml ;;
    text) printf '%s\n' VERSION ;;
  esac
}

write_version() {
  local version="$1"
  case "$ADAPTER" in
    node)
      printf '{\n  "name": "app",\n  "version": "%s"\n}\n' "$version" >package.json
      printf '{\n  "name": "app",\n  "version": "%s",\n  "lockfileVersion": 3,\n  "packages": {\n    "": {\n      "name": "app",\n      "version": "%s"\n    }\n  }\n}\n' "$version" "$version" >package-lock.json
      ;;
    python) printf '[project]\nname = "app"\nversion = "%s"\n' "$version" >pyproject.toml ;;
    text) printf '%s\n' "$version" >VERSION ;;
  esac
}

# main and develop on the same commit at the given version, main tagged.
start_at_version() {
  ADAPTER="$1"
  write_version "$2"
  git add -A
  git commit --quiet -m "chore: set version $2"
  git tag -a "v$2" -m "Release $2"
  git push --quiet origin main "v$2"
  git branch --quiet -f develop main
  git push --quiet -f origin develop
  git clone --quiet "$SCENARIO_REMOTE" "$HOST_CLONE"
}

remote_git() {
  git --git-dir="$SCENARIO_REMOTE" "$@"
}

remote_sha() {
  remote_git rev-parse --verify "$1^{commit}"
}

# Version stored in the version file(s) of a remote ref; for node the lock
# file must agree with package.json.
remote_version() {
  local ref="$1" version
  case "$ADAPTER" in
    node)
      version="$(remote_git show "${ref}:package.json" | sed -n 's/^  "version": "\(.*\)",*$/\1/p')"
      [ "$(remote_git show "${ref}:package-lock.json" | grep -c "\"version\": \"${version}\"")" -eq 2 ] || return 1
      ;;
    python) version="$(remote_git show "${ref}:pyproject.toml" | sed -n 's/^version = "\(.*\)"$/\1/p')" ;;
    text) version="$(remote_git show "${ref}:VERSION")" ;;
  esac
  printf '%s\n' "$version"
}

assert_versions() {
  local main="$1" develop="$2"
  [ "$(remote_version main)" = "$main" ]
  [ "$(remote_version develop)" = "$develop" ]
}

# Runs a toolkit command in the work clone, requires success with no stderr
# (or the stderr given with --stderr) and checks it never moved main or
# develop on the remote.
toolkit() {
  local expected_stderr="" before
  if [ "$1" = "--stderr" ]; then
    expected_stderr="$2"
    shift 2
  fi
  before="$(remote_git rev-parse refs/heads/main refs/heads/develop)"
  : >"$GH_STUB_LOG"
  run --separate-stderr gitflow "$@"
  [ "$status" -eq 0 ]
  [ "$stderr" = "$expected_stderr" ]
  [ "$(remote_git rev-parse refs/heads/main refs/heads/develop)" = "$before" ]
}

# The last toolkit command opened exactly one pull request: head into base.
assert_pr() {
  local base="$1" head="$2" title="$3" prefix
  prefix="$(printf 'pr\tcreate\t--base\t%s\t--head\t%s\t--title\t%s\t--body\t' "$base" "$head" "$title")"
  [ "$(grep -c $'^pr\tcreate\t' "$GH_STUB_LOG")" -eq 1 ]
  [ "$(grep $'^pr\tcreate\t' "$GH_STUB_LOG" | cut -c "1-${#prefix}")" = "$prefix" ]
}

host_git() {
  git -C "$HOST_CLONE" "$@"
}

# Short-lived branches are deleted once merged (docs/merge-policy.md): the
# toolkit treats any release/* left on the remote as still open.
delete_merged_branch() {
  [ "$1" = "main" ] || host_git push --quiet origin --delete "$1"
}

# "Rebase and merge" on the host: the branch commits replayed on the target.
simulate_rebase_merge() {
  local branch="$1" target="$2"
  host_git fetch --quiet origin
  host_git switch --quiet -C "$branch" "origin/${branch}"
  host_git rebase --quiet "origin/${target}"
  host_git push --quiet origin "${branch}:refs/heads/${target}"
  delete_merged_branch "$branch"
}

# "Create a merge commit" on the host. With --keep-target-version, conflicts
# limited to the version files are resolved with the target's version, as a
# maintainer does when back-merging a hotfix into an open release.
simulate_merge_commit() {
  local branch="$1" target="$2" keep_target="${3:-}" file
  host_git fetch --quiet origin
  host_git switch --quiet -C "$target" "origin/${target}"
  if ! host_git merge --quiet --no-ff -m "Merge ${branch} into ${target}" "origin/${branch}" >/dev/null; then
    [ "$keep_target" = "--keep-target-version" ] || return 1
    while IFS= read -r file; do
      host_git checkout --ours -- "$file"
      host_git add -- "$file"
    done <<EOF
$(version_files)
EOF
    host_git commit --quiet --no-edit
  fi
  host_git push --quiet origin "$target"
  delete_merged_branch "$branch"
}

assert_merge_commit() {
  local ref="$1" second_parent="$2"
  [ "$(remote_git rev-list --parents -n 1 "$ref" | wc -w | tr -d ' ')" -eq 3 ]
  [ "$(remote_sha "${ref}^2")" = "$second_parent" ]
}

pull_main() {
  git switch --quiet main
  git pull --quiet --ff-only origin main
}

run_full_cycle() {
  start_at_version "$1" 1.4.2

  # 1. Work branch: PR into develop, rebase-merged.
  toolkit start feat login
  [ "$(git symbolic-ref --short HEAD)" = "feat/login" ]
  [ "$(git rev-parse HEAD)" = "$(remote_sha develop)" ]
  printf 'login\n' >login.txt
  git add login.txt
  git commit --quiet -m "feat: add login form"
  toolkit finish
  assert_pr develop feat/login "feat: add login form"
  [ "$(remote_sha feat/login)" = "$(git rev-parse HEAD)" ]
  simulate_rebase_merge feat/login develop
  [ "$(remote_git log -1 --format=%s develop)" = "feat: add login form" ]
  [ "$(remote_git rev-list --merges --count main..develop)" -eq 0 ]
  assert_versions 1.4.2 1.4.2

  # 2. Release: one bump commit over develop, PR into main, merge commit.
  toolkit start release
  [ "$(git symbolic-ref --short HEAD)" = "release/1.5.0" ]
  [ "$(remote_git rev-list --count develop..release/1.5.0)" -eq 1 ]
  [ "$(remote_sha release/1.5.0^)" = "$(remote_sha develop)" ]
  [ "$(remote_version release/1.5.0)" = "1.5.0" ]
  assert_versions 1.4.2 1.4.2
  toolkit finish
  assert_pr main release/1.5.0 "chore(release): 1.5.0"
  local release_head
  release_head="$(remote_sha release/1.5.0)"
  simulate_merge_commit release/1.5.0 main
  assert_merge_commit main "$release_head"
  assert_versions 1.5.0 1.4.2
  local release_merge
  release_merge="$(remote_sha main)"

  # 3. Tag the merge commit on main.
  pull_main
  toolkit tag
  [ "$(remote_sha v1.5.0)" = "$release_merge" ]
  [ "$(git rev-parse 'v1.5.0^{commit}')" = "$release_merge" ]

  # 4. Back-merge main into develop with a merge commit.
  toolkit sync
  assert_pr develop main "chore(release): back-merge main into develop"
  simulate_merge_commit main develop
  assert_merge_commit develop "$release_merge"
  assert_versions 1.5.0 1.5.0
  git fetch --quiet origin
  git merge-base --is-ancestor origin/main origin/develop
  [ "$(git describe --tags --abbrev=0 origin/develop)" = "v1.5.0" ]
  local develop_after_sync
  develop_after_sync="$(remote_sha develop)"

  # 5. Hotfix from main: PR into main, merge commit, tag.
  toolkit start hotfix
  [ "$(git symbolic-ref --short HEAD)" = "hotfix/1.5.1" ]
  [ "$(remote_sha hotfix/1.5.1^)" = "$release_merge" ]
  [ "$(remote_version hotfix/1.5.1)" = "1.5.1" ]
  printf 'fix\n' >fix.txt
  git add fix.txt
  git commit --quiet -m "fix: handle empty login"
  local fix_commit
  fix_commit="$(git rev-parse HEAD)"
  toolkit finish
  assert_pr main hotfix/1.5.1 "chore(release): 1.5.1"
  [ "$(remote_sha hotfix/1.5.1)" = "$fix_commit" ]
  simulate_merge_commit hotfix/1.5.1 main
  assert_merge_commit main "$fix_commit"
  assert_versions 1.5.1 1.5.0
  local hotfix_merge
  hotfix_merge="$(remote_sha main)"
  pull_main
  toolkit tag
  [ "$(remote_sha v1.5.1)" = "$hotfix_merge" ]
  [ "$(remote_sha v1.5.0)" = "$release_merge" ]

  # 6. A new release opened before the hotfix is synced receives the back-merge.
  # develop still holds 1.5.0, so the toolkit warns that the tag is ahead.
  toolkit --stderr "gitflow: warning: version file $(version_files | head -n 1) on origin/develop is 1.5.0, behind 1.5.1 from tag v1.5.1" \
    start release
  [ "$(git symbolic-ref --short HEAD)" = "release/1.6.0" ]
  [ "$(remote_sha release/1.6.0^)" = "$develop_after_sync" ]
  [ "$(remote_version release/1.6.0)" = "1.6.0" ]
  toolkit sync
  assert_pr release/1.6.0 main "chore(release): back-merge main into release/1.6.0"
  simulate_merge_commit main release/1.6.0 --keep-target-version
  assert_merge_commit release/1.6.0 "$hotfix_merge"
  git fetch --quiet origin
  git merge-base --is-ancestor "$fix_commit" origin/release/1.6.0
  [ "$(remote_version release/1.6.0)" = "1.6.0" ]
  [ "$(remote_git show release/1.6.0:fix.txt)" = "fix" ]
  [ "$(remote_sha develop)" = "$develop_after_sync" ]
  assert_versions 1.5.1 1.5.0
}

@test "full release and hotfix cycle (node)" {
  run_full_cycle node
}

@test "full release and hotfix cycle (python)" {
  run_full_cycle python
}

@test "full release and hotfix cycle (text)" {
  run_full_cycle text
}

# Runs a toolkit command with --json: requires success, exactly one JSON
# document on stdout with ok true, and a remote main/develop left alone.
toolkit_json() {
  local before
  before="$(remote_git rev-parse refs/heads/main refs/heads/develop)"
  : >"$GH_STUB_LOG"
  run --separate-stderr gitflow "$@" --json
  [ "$status" -eq 0 ]
  [ "${#lines[@]}" -eq 1 ]
  [ "$(json_value "$output" ok)" = true ]
  [ "$(json_value "$output" command)" = "\"$1\"" ]
  [ "$(remote_git rev-parse refs/heads/main refs/heads/develop)" = "$before" ]
}

@test "full cycle with --json: every command prints one parseable document" {
  start_at_version text 1.4.2

  toolkit_json status
  [ "$(json_value "$output" result.next)" = '{"release":"1.5.0","majorRelease":"2.0.0","hotfix":"1.4.3"}' ]
  [ "$(json_value "$output" result.actions.startWork.available)" = true ]

  toolkit_json start feat login
  [ "$(json_value "$output" result.branch)" = '"feat/login"' ]
  printf 'login\n' >login.txt
  git add login.txt
  git commit --quiet -m "feat: add login form"
  toolkit_json finish
  [ "$(json_value "$output" result.base)" = '"develop"' ]
  [ "$(json_value "$output" result.mergeMethod)" = '"rebase"' ]
  [ "$(json_value "$output" result.pullRequest.state)" = '"created"' ]
  assert_pr develop feat/login "feat: add login form"
  simulate_rebase_merge feat/login develop

  git fetch --quiet --prune origin
  toolkit_json status
  local next_release
  next_release="$(json_text "$output" result.next.release)"
  toolkit_json start release
  [ "$(json_value "$output" result.branch)" = "\"release/${next_release}\"" ]
  [ "$(json_value "$output" result.pushed)" = true ]
  toolkit_json status
  [ "$(json_value "$output" result.branchType)" = '"release"' ]
  [ "$(json_value "$output" result.openRelease)" = "\"release/${next_release}\"" ]
  [ "$(json_value "$output" result.actions.finish.available)" = true ]
  toolkit_json finish
  [ "$(json_value "$output" result.base)" = '"main"' ]
  [ "$(json_value "$output" result.mergeMethod)" = '"merge"' ]
  simulate_merge_commit "release/${next_release}" main

  pull_main
  toolkit_json tag
  [ "$(json_value "$output" result.tag)" = "\"v${next_release}\"" ]
  [ "$(json_value "$output" result.created)" = true ]
  [ "$(remote_sha "v${next_release}")" = "$(remote_sha main)" ]

  toolkit_json sync
  [ "$(json_value "$output" result.upToDate)" = false ]
  [ "$(json_value "$output" result.base)" = '"develop"' ]
  assert_pr develop main "chore(release): back-merge main into develop"
  simulate_merge_commit main develop

  git fetch --quiet --prune origin
  toolkit_json status
  [ "$(json_value "$output" result.next.release)" = '"1.6.0"' ]
  [ "$(json_value "$output" result.next.hotfix)" = '"1.5.1"' ]
  [ "$(json_value "$output" warnings)" = '[]' ]
}
