#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  create_scenario
  export GH_STUB_LOG="${BATS_TEST_TMPDIR}/gh.log"
  STUB_BIN="${BATS_TEST_TMPDIR}/stub-bin"
  mkdir -p "$STUB_BIN"
  ln -s "${GITFLOW_ROOT}/test/helpers/gh-stub" "${STUB_BIN}/gh"
}

# Commits VERSION on main and points develop at the same commit, locally
# and on the remote.
commit_version() {
  printf '%s\n' "$1" >VERSION
  git add VERSION
  git commit --quiet -m "chore: set version $1"
  git push --quiet origin main
  git branch --quiet -f develop main
  git push --quiet -f origin develop
}

# Runs the CLI with PATH set to $1 inside the child only.
run_cli_with_path() {
  local path="$1" test_bash
  shift
  test_bash="$(command -v "${GITFLOW_TEST_BASH:-bash}")"
  run --separate-stderr env PATH="$path" "$test_bash" "${GITFLOW_ROOT}/bin/gitflow" "$@"
}

with_gh_stub() {
  run_cli_with_path "${STUB_BIN}:${PATH}" "$@"
}

# A bin dir holding only the tools the CLI needs, so no real gh is reachable.
without_gh() {
  local bin="${BATS_TEST_TMPDIR}/no-gh-bin" tool
  mkdir -p "$bin"
  for tool in git dirname readlink cat mktemp rm env bash; do
    ln -sf "$(command -v "$tool")" "${bin}/${tool}"
  done
  ! PATH="$bin" command -v gh >/dev/null
  run_cli_with_path "$bin" "$@"
}

status_json() {
  with_gh_stub status --json "$@"
  [ "$status" -eq 0 ]
  [ "${#lines[@]}" -eq 1 ]
}

push_from_other_clone() {
  local other="${BATS_TEST_TMPDIR}/other"
  git clone --quiet "${SCENARIO_REMOTE}" "$other"
  git -C "$other" push --quiet origin "origin/main:refs/heads/$1"
}

snapshot() {
  git for-each-ref --format='%(refname) %(objectname)'
  git status --porcelain
  git rev-parse HEAD
  git symbolic-ref --quiet HEAD || true
  git stash list
}

@test "status --json reports versions, open branches and the next versions" {
  commit_version 1.4.2
  git push --quiet origin main:refs/heads/hotfix/1.4.3
  git fetch --quiet origin
  git switch --quiet develop

  status_json

  [ "$(json_value "$output" command)" = '"status"' ]
  [ "$(json_value "$output" ok)" = true ]
  [ "$(json_value "$output" result.next)" = '{"release":"1.5.0","majorRelease":"2.0.0","hotfix":"1.4.4"}' ]
  [ "$(json_value "$output" result.openHotfixes)" = '["hotfix/1.4.3"]' ]
  [ "$(json_value "$output" result.openRelease)" = null ]
  [ "$(json_value "$output" result.version)" = '{"current":"1.4.2","file":"VERSION","adapter":"text"}' ]
  [ "$(json_value "$output" result.branch)" = '"develop"' ]
  [ "$(json_value "$output" result.branchType)" = '"develop"' ]
  [ "$(json_value "$output" result.operation)" = null ]
  [ "$(json_value "$output" result.clean)" = true ]
  [ "$(json_value "$output" result.config)" = '{"mainBranch":"main","developBranch":"develop","remote":"origin","tagPrefix":"v"}' ]
  [ "$(json_value "$output" result.gh)" = '{"installed":true,"authenticated":true}' ]
  # A remote hotfix branch is ahead of the version file, as start would warn.
  [ "$(json_value "$output" warnings)" = '["version file VERSION on origin/develop is 1.4.2, behind 1.4.3 from remote branch hotfix/1.4.3","version file VERSION on origin/main is 1.4.2, behind 1.4.3 from remote branch hotfix/1.4.3"]' ]
}

@test "status --json reports the repository paths and the toolkit version" {
  status_json

  [ "$(json_text "$output" result.cliVersion)" = "$(cat "${GITFLOW_ROOT}/VERSION")" ]
  [ "$(json_text "$output" result.repoRoot)" = "$(git rev-parse --show-toplevel)" ]
  [ "$(json_text "$output" result.gitDir)" = "$(git rev-parse --show-toplevel)/.git" ]
  [ "$(json_text "$output" result.gitCommonDir)" = "$(git rev-parse --show-toplevel)/.git" ]
  [ "$(json_value "$output" result.remote)" = "{\"name\":\"origin\",\"url\":\"${SCENARIO_REMOTE}\",\"webUrl\":null}" ]
}

@test "status --json in a linked worktree reports both git directories" {
  local root
  root="$(git rev-parse --show-toplevel)"
  git worktree add --quiet "${BATS_TEST_TMPDIR}/linked" develop
  cd "${BATS_TEST_TMPDIR}/linked"

  status_json

  [ "$(json_text "$output" result.repoRoot)" = "$(git rev-parse --show-toplevel)" ]
  [ "$(json_text "$output" result.gitDir)" = "${root}/.git/worktrees/linked" ]
  [ "$(json_text "$output" result.gitCommonDir)" = "${root}/.git" ]
}

@test "status --json reports the web URL of a GitHub remote" {
  git remote set-url origin git@github.com:acme/app.git

  status_json

  [ "$(json_value "$output" result.remote)" = '{"name":"origin","url":"git@github.com:acme/app.git","webUrl":"https://github.com/acme/app"}' ]
}

@test "status next versions match what start creates" {
  commit_version 1.4.2
  git push --quiet origin main:refs/heads/hotfix/1.4.3
  git fetch --quiet origin
  status_json
  local release major hotfix
  release="$(json_text "$output" result.next.release)"
  major="$(json_text "$output" result.next.majorRelease)"
  hotfix="$(json_text "$output" result.next.hotfix)"

  run --separate-stderr gitflow start release
  [ "$status" -eq 0 ]
  [ "$(git symbolic-ref --short HEAD)" = "release/${release}" ]

  git switch --quiet main
  run --separate-stderr gitflow start hotfix
  [ "$status" -eq 0 ]
  [ "$(git symbolic-ref --short HEAD)" = "hotfix/${hotfix}" ]

  git switch --quiet main
  git push --quiet origin --delete "release/${release}"
  run --separate-stderr gitflow start release --major
  [ "$status" -eq 0 ]
  [ "$(git symbolic-ref --short HEAD)" = "release/${major}" ]
}

@test "status --json reports the open release" {
  commit_version 1.4.2
  git push --quiet origin develop:refs/heads/release/1.5.0
  git fetch --quiet origin

  status_json

  [ "$(json_value "$output" result.openRelease)" = '"release/1.5.0"' ]
  [ "$(json_value "$output" result.next.release)" = '"1.6.0"' ]
}

@test "status --json with two open releases reports no open release and a warning" {
  commit_version 1.4.2
  git push --quiet origin develop:refs/heads/release/1.5.0 develop:refs/heads/release/1.6.0
  git fetch --quiet origin

  status_json

  [ "$(json_value "$output" result.openRelease)" = null ]
  [ "$(json_value "$output" warnings.0)" = '"more than one release branch is open: release/1.5.0 release/1.6.0"' ]
}

@test "status --json classifies the current branch" {
  local branch expected
  while read -r branch expected; do
    git switch --quiet -C "$branch" main
    status_json
    [ "$(json_value "$output" result.branch)" = "\"${branch}\"" ]
    [ "$(json_value "$output" result.branchType)" = "\"${expected}\"" ] || {
      echo "$branch: $(json_value "$output" result.branchType)"
      return 1
    }
  done <<'EOF_BRANCHES'
feat/login feat
bugfix/x bugfix
chore/x chore
docs/x docs
release/1.5.0 release
hotfix/1.4.3 hotfix
release/next other
spike other
main main
develop develop
EOF_BRANCHES
}

@test "status --json honours the configured branches and remote" {
  printf 'main_branch=trunk\ndevelop_branch=next\nremote=upstream\ntag_prefix=\n' >.gitflow-toolkit
  git remote rename origin upstream
  git switch --quiet -c trunk

  status_json

  [ "$(json_value "$output" result.branchType)" = '"main"' ]
  [ "$(json_value "$output" result.config)" = '{"mainBranch":"trunk","developBranch":"next","remote":"upstream","tagPrefix":""}' ]
  [ "$(json_value "$output" result.remote.name)" = '"upstream"' ]
  [ "$(json_value "$output" result.clean)" = false ]
}

@test "status --json on a detached HEAD reports it" {
  git switch --quiet --detach HEAD

  status_json

  [ "$(json_value "$output" result.branch)" = null ]
  [ "$(json_value "$output" result.branchType)" = '"detached"' ]
}

@test "status --json during a rebase reports the operation" {
  git switch --quiet -c topic
  printf 'topic\n' >README.md
  git commit --quiet -am "chore: topic change"
  git switch --quiet main
  printf 'main\n' >README.md
  git commit --quiet -am "chore: main change"
  git switch --quiet topic
  run git rebase --quiet main
  [ "$status" -ne 0 ]

  status_json

  [ "$(json_value "$output" result.operation)" = '"rebase"' ]
  [ "$(json_value "$output" result.branchType)" = '"detached"' ]
  [ "$(json_value "$output" result.clean)" = false ]
}

@test "status --json without a version file reports null versions and a warning" {
  status_json

  [ "$(json_value "$output" result.version)" = null ]
  [ "$(json_value "$output" result.next)" = '{"release":null,"majorRelease":null,"hotfix":null}' ]
  [ "$(json_value "$output" warnings)" = '["no version file found at the repo root (supported: package.json, pyproject.toml, VERSION); set version_adapter or version_file in .gitflow-toolkit"]' ]
}

@test "status --json with several version files reports a warning" {
  commit_version 1.4.2
  printf '{"name":"x","version":"1.4.2"}\n' >package.json

  status_json

  [ "$(json_value "$output" result.version)" = null ]
  [ "$(json_value "$output" result.next.release)" = null ]
  [[ "$(json_value "$output" warnings.0)" == '"several version files found at the repo root (package.json, VERSION)'* ]]
  [ "$(json_value "$output" result.clean)" = false ]
}

@test "status --json without develop on the remote reports a warning" {
  commit_version 1.4.2
  git push --quiet origin --delete develop
  git fetch --quiet --prune origin

  status_json

  [ "$(json_value "$output" result.next)" = '{"release":null,"majorRelease":null,"hotfix":"1.4.3"}' ]
  [ "$(json_value "$output" warnings)" = "[\"branch 'origin/develop' not found; create 'develop' on 'origin' first\"]" ]
}

@test "status --json without the remote reports a null remote" {
  commit_version 1.4.2
  git remote remove origin

  status_json

  [ "$(json_value "$output" result.remote)" = null ]
  [ "$(json_value "$output" result.next.hotfix)" = null ]
  [ "$(json_value "$output" result.version.current)" = '"1.4.2"' ]
  [ "$(json_value "$output" warnings.0)" = "\"remote 'origin' not found\"" ]
}

@test "status --json reports the version-file warning once" {
  commit_version 1.4.2
  git tag v1.6.0
  git push --quiet origin v1.6.0

  status_json

  [ "$(json_value "$output" result.next.release)" = '"1.7.0"' ]
  [ "$(json_value "$output" warnings)" = '["version file VERSION on origin/develop is 1.4.2, behind 1.6.0 from tag v1.6.0","version file VERSION on origin/main is 1.4.2, behind 1.6.0 from tag v1.6.0"]' ]
}

@test "status --json reports gh availability" {
  commit_version 1.4.2

  status_json
  [ "$(json_value "$output" result.gh)" = '{"installed":true,"authenticated":true}' ]

  GH_STUB_AUTH_STATUS=1 status_json
  [ "$(json_value "$output" result.gh)" = '{"installed":true,"authenticated":false}' ]
  [ "$(json_value "$output" warnings)" = '[]' ]

  without_gh status --json
  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.gh)" = '{"installed":false,"authenticated":false}' ]
}

@test "status changes neither refs nor the working tree" {
  commit_version 1.4.2
  git push --quiet origin main:refs/heads/hotfix/1.4.3
  git fetch --quiet origin
  printf 'dirty\n' >>README.md
  printf 'new\n' >untracked.txt
  local before
  before="$(snapshot)"

  with_gh_stub status
  [ "$status" -eq 0 ]
  [ "$(snapshot)" = "$before" ]

  status_json
  [ "$(snapshot)" = "$before" ]
  [ "$(grep -v '^auth	status$' "$GH_STUB_LOG" || true)" = "" ]
}

@test "status reads only local refs unless --fetch is given" {
  commit_version 1.4.2
  push_from_other_clone hotfix/1.4.3

  status_json
  [ "$(json_value "$output" result.openHotfixes)" = '[]' ]
  [ -z "$(git for-each-ref refs/remotes/origin/hotfix)" ]

  status_json --fetch
  [ "$(json_value "$output" result.openHotfixes)" = '["hotfix/1.4.3"]' ]
}

@test "status --fetch fails like the other commands when the remote is unreachable" {
  git remote set-url origin "${BATS_TEST_TMPDIR}/missing.git"

  run --separate-stderr gitflow status --fetch --json

  [ "$status" -eq 1 ]
  [ "$(json_value "$output" error.message)" = "\"could not fetch from 'origin'\"" ]
}

@test "status outside a git work tree exits 1" {
  mkdir "${BATS_TEST_TMPDIR}/plain"
  cd "${BATS_TEST_TMPDIR}/plain"
  export GIT_CEILING_DIRECTORIES="${BATS_TEST_TMPDIR}"

  run --separate-stderr gitflow status
  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: not inside a git work tree" ]

  run --separate-stderr gitflow status --json
  [ "$status" -eq 1 ]
  [ "$(json_value "$output" error.message)" = '"not inside a git work tree"' ]
}

@test "status with an unknown argument exits 2" {
  run --separate-stderr gitflow status --frobnicate

  [ "$status" -eq 2 ]
  [ "$stderr" = "gitflow: error: usage: gitflow status [--fetch]" ]
}

@test "status with a malformed config exits 1" {
  printf 'nonsense\n' >.gitflow-toolkit

  run --separate-stderr gitflow status

  [ "$status" -eq 1 ]
  [[ "$stderr" == "gitflow: error: "*".gitflow-toolkit:1: malformed line, expected key=value" ]]
}

@test "status prints a human summary on stdout" {
  commit_version 1.4.2
  git push --quiet origin main:refs/heads/hotfix/1.4.3
  git fetch --quiet origin
  git switch --quiet -c feat/login develop

  with_gh_stub status

  [ "$status" -eq 0 ]
  [ "$stderr" = "$(printf '%s\n%s' \
    "gitflow: warning: version file VERSION on origin/develop is 1.4.2, behind 1.4.3 from remote branch hotfix/1.4.3" \
    "gitflow: warning: version file VERSION on origin/main is 1.4.2, behind 1.4.3 from remote branch hotfix/1.4.3")" ]
  [[ "$output" == "Repository:     $(git rev-parse --show-toplevel)"* ]]
  [[ "$output" == *"Branch:         feat/login (feat)"* ]]
  [[ "$output" == *"Operation:      -"* ]]
  [[ "$output" == *"Working tree:   clean"* ]]
  [[ "$output" == *"Version:        1.4.2 (VERSION, text adapter)"* ]]
  [[ "$output" == *"Open release:   -"* ]]
  [[ "$output" == *"Open hotfixes:  hotfix/1.4.3"* ]]
  [[ "$output" == *"Next release:   1.5.0 (major: 2.0.0)"* ]]
  [[ "$output" == *"Next hotfix:    1.4.4"* ]]
  [[ "$output" == *"Remote:         origin (${SCENARIO_REMOTE})"* ]]
  [[ "$output" == *"GitHub CLI:     installed, authenticated"* ]]
}

@test "status prints warnings on stderr and dashes for unknown values" {
  with_gh_stub status

  [ "$status" -eq 0 ]
  [[ "$output" == *"Version:        -"* ]]
  [[ "$output" == *"Next release:   -"* ]]
  [[ "$output" == *"Next hotfix:    -"* ]]
  [ "$stderr" = "gitflow: warning: no version file found at the repo root (supported: package.json, pyproject.toml, VERSION); set version_adapter or version_file in .gitflow-toolkit" ]
}

# Action availability hints (advisory: the commands check again).

action() {
  json_value "$output" "result.actions.$1"
}

@test "status --json reports every action on a clean develop" {
  commit_version 1.4.2
  git switch --quiet develop

  status_json

  [ "$(json_value "$output" result.actions)" = '{"startWork":{"available":true,"reason":null},"startRelease":{"available":true,"reason":null},"startHotfix":{"available":true,"reason":null},"finish":{"available":false,"reason":"'"'finish' applies to release/X.Y.Z, hotfix/X.Y.Z and feat|bugfix|chore|docs/<name> branches (current: 'develop')"'"},"sync":{"available":false,"reason":"nothing to sync: '"'develop' already contains 'main'"'"},"tag":{"available":false,"reason":"'"'tag' must run on 'main' (current: 'develop')"'"}}' ]
}

@test "status --json on a dirty develop reports why start is unavailable" {
  commit_version 1.4.2
  git switch --quiet develop
  printf 'dirty\n' >>README.md

  status_json

  [ "$(action startRelease)" = '{"available":false,"reason":"working tree has uncommitted or untracked changes; commit or stash them first"}' ]
  [ "$(action startWork.available)" = false ]
  [ "$(action startHotfix.available)" = false ]
}

@test "status --json with an open release reports start release as unavailable" {
  commit_version 1.4.2
  git push --quiet origin develop:refs/heads/release/1.5.0
  git fetch --quiet origin

  status_json

  [ "$(action startRelease)" = "{\"available\":false,\"reason\":\"a release is already open on 'origin': release/1.5.0; finish it before starting another\"}" ]
  [ "$(action startHotfix.available)" = true ]
  [ "$(action sync.available)" = false ]
}

@test "status --json reports the version error as the start release reason" {
  status_json

  [ "$(action startRelease.available)" = false ]
  [[ "$(action startRelease.reason)" == '"no version file found at the repo root'* ]]
  [[ "$(action startHotfix.reason)" == '"no version file found at the repo root'* ]]
  [ "$(action startWork.available)" = true ]
}

@test "status --json on a release branch reports finish as available" {
  commit_version 1.4.2
  git switch --quiet -c release/1.5.0 develop

  status_json

  [ "$(action finish)" = '{"available":true,"reason":null}' ]
  [ "$(action tag.available)" = false ]
}

@test "status --json on a work branch reports finish as available" {
  commit_version 1.4.2
  git switch --quiet -c feat/login develop

  status_json

  [ "$(action finish.available)" = true ]
}

@test "status --json on main reports tag as available and finish as not" {
  commit_version 1.4.2

  status_json

  [ "$(action tag)" = '{"available":true,"reason":null}' ]
  [ "$(action finish.available)" = false ]
}

@test "status --json reports tag as unavailable when the tag is on another commit" {
  commit_version 1.4.2
  git tag -a v1.4.2 -m "Release 1.4.2" HEAD~1

  status_json

  [ "$(action tag)" = "{\"available\":false,\"reason\":\"tag 'v1.4.2' already exists on a different commit\"}" ]
}

@test "status --json reports sync as available when main is ahead" {
  commit_version 1.4.2
  git commit --quiet --allow-empty -m "fix: hotfix on main"
  git push --quiet origin main
  git fetch --quiet origin

  status_json

  [ "$(action sync)" = '{"available":true,"reason":null}' ]
}

@test "status --json on a detached HEAD reports branch actions as unavailable" {
  commit_version 1.4.2
  git switch --quiet --detach HEAD

  status_json

  [ "$(action finish.reason)" = '"HEAD is detached; check out a branch first"' ]
  [ "$(action startWork.available)" = false ]
}

@test "status prints the actions in the human summary" {
  commit_version 1.4.2
  git switch --quiet develop
  printf 'dirty\n' >>README.md

  with_gh_stub status

  [ "$status" -eq 0 ]
  [[ "$output" == *$'Actions:\n  start work     unavailable: working tree has uncommitted or untracked changes; commit or stash them first'* ]]
  [[ "$output" == *"  sync           unavailable: nothing to sync: 'develop' already contains 'main'"* ]]
}

@test "status --json reports the clone layout with one worktree" {
  run --separate-stderr gitflow status --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.layout.kind)" = '"clone"' ]
  [ "$(json_value "$output" result.layout.worktreeCount)" = 1 ]
  [ "$(json_text "$output" result.layout.commonDir)" = "$(cd -P "$(git rev-parse --git-common-dir)" && pwd)" ]
  [ "$(json_text "$output" result.layout.worktreeRoot)" = "$(cd -P .. && pwd)/work.worktrees" ]
}

@test "status --json counts the worktrees of a clone" {
  git worktree add --quiet -b feat/side "${BATS_TEST_TMPDIR}/side" origin/develop

  run --separate-stderr gitflow status --json

  [ "$(json_value "$output" result.layout.worktreeCount)" = 2 ]
}

@test "status reports the container layout" {
  cd "${BATS_TEST_TMPDIR}"
  create_container

  run --separate-stderr gitflow status --json
  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.layout.kind)" = '"container"' ]
  [ "$(json_value "$output" result.layout.worktreeCount)" = 1 ]
  [ "$(json_text "$output" result.layout.containerDir)" = "${CONTAINER_DIR}" ]

  run --separate-stderr gitflow status
  [[ "$output" == *"Layout:         container, 1 worktree (${CONTAINER_DIR})"* ]]
}

@test "status shows no layout line in a plain clone" {
  run --separate-stderr gitflow status

  [ "$status" -eq 0 ]
  [[ "$output" != *"Layout:"* ]]
}
