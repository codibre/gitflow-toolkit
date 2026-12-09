#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  export GIT_CEILING_DIRECTORIES="${BATS_TEST_TMPDIR}"
  create_container
  set_version 1.4.2
}

# Commits VERSION on develop and points main at the same commit, locally
# and on the remote.
set_version() {
  printf '%s\n' "$1" >"${CONTAINER_DIR}/develop/VERSION"
  git -C "${CONTAINER_DIR}/develop" add VERSION
  git -C "${CONTAINER_DIR}/develop" commit --quiet -m "chore: set version $1"
  git -C "${CONTAINER_DIR}/develop" push --quiet origin develop develop:main
  git fetch --quiet origin
  git branch --quiet -f main origin/main
}

remote_git() {
  git --git-dir="${CONTAINER_REMOTE}" "$@"
}

worktree_count() {
  git --git-dir="${CONTAINER_GIT_DIR}" worktree list --porcelain | grep -c "^worktree "
}

@test "add release cuts the next minor in a new worktree from the container directory" {
  local develop_head before
  develop_head="$(git rev-parse HEAD)"
  printf 'dirty\n' >>README.md
  before="$(git status --porcelain)"
  cd "${CONTAINER_DIR}"

  run --separate-stderr gitflow worktree add release

  [ "$status" -eq 0 ]
  [ "$output" = "${CONTAINER_DIR}/release/1.5.0" ]
  [[ "$stderr" == *"Created 'release/1.5.0' from 'origin/develop' with version 1.5.0 and pushed it to 'origin'."* ]]
  [ "$(remote_git rev-list --count develop..release/1.5.0)" -eq 1 ]
  [ "$(remote_git log -1 --format=%s release/1.5.0)" = "chore(release): bump version to 1.5.0" ]
  [ "$(remote_git show release/1.5.0:VERSION)" = 1.5.0 ]
  [ "$(git -C "$output" symbolic-ref --short HEAD)" = release/1.5.0 ]
  [ "$(git -C "$output" rev-parse --abbrev-ref '@{upstream}')" = origin/release/1.5.0 ]
  [ -z "$(git -C "$output" status --porcelain)" ]
  [ "$(git -C "${CONTAINER_DIR}/develop" rev-parse HEAD)" = "$develop_head" ]
  [ "$(git -C "${CONTAINER_DIR}/develop" status --porcelain)" = "$before" ]
  [ "$(worktree_count)" -eq 3 ]
}

@test "add release --major and --version follow start's rules" {
  run --separate-stderr gitflow worktree add release --major
  [ "$status" -eq 0 ]
  [ "$output" = "${CONTAINER_DIR}/release/2.0.0" ]
}

@test "add release --version uses the explicit version" {
  run --separate-stderr gitflow worktree add release --version 1.7.0 --json

  [ "$status" -eq 0 ]
  [ "$(json_text "$output" result.path)" = "${CONTAINER_DIR}/release/1.7.0" ]
  [ "$(json_value "$output" result.version)" = '"1.7.0"' ]
  [ "$(json_value "$output" result.base)" = '"origin/develop"' ]
  [ "$(json_value "$output" result.pushed)" = true ]
  [ "$(json_value "$output" result.created)" = true ]
  [ "$(json_value "$output" result.type)" = '"release"' ]
  [ "$(json_value "$output" result.name)" = '"1.7.0"' ]
}

@test "add hotfix cuts the next patch from the remote main" {
  git -C "${CONTAINER_DIR}/develop" commit --quiet --allow-empty -m "chore: develop moves on"
  git -C "${CONTAINER_DIR}/develop" push --quiet origin develop

  run --separate-stderr gitflow worktree add hotfix

  [ "$status" -eq 0 ]
  [ "$output" = "${CONTAINER_DIR}/hotfix/1.4.3" ]
  [ "$(remote_git rev-parse hotfix/1.4.3^)" = "$(remote_git rev-parse main)" ]
}

@test "add release refuses a second open release as start does" {
  gitflow worktree add release >/dev/null 2>&1

  run --separate-stderr gitflow worktree add release

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: a release is already open on 'origin': release/1.5.0; finish it before starting another" ]
}

@test "a failure before the push removes the worktree and the branch" {
  printf '#!/bin/sh\nexit 1\n' >"${CONTAINER_GIT_DIR}/hooks/pre-commit"
  chmod +x "${CONTAINER_GIT_DIR}/hooks/pre-commit"

  run --separate-stderr gitflow worktree add release

  [ "$status" -eq 1 ]
  [[ "$stderr" == *"gitflow: error: could not commit the version bump on 'release/1.5.0'" ]]
  [ ! -e "${CONTAINER_DIR}/release" ]
  run git show-ref --verify --quiet refs/heads/release/1.5.0
  [ "$status" -ne 0 ]
  [ -z "$(remote_git for-each-ref refs/heads/release)" ]
  [ "$(worktree_count)" -eq 2 ]
}

@test "a failed push keeps the worktree and the local branch" {
  printf '#!/bin/sh\nexit 1\n' >"${CONTAINER_REMOTE}/hooks/pre-receive"
  chmod +x "${CONTAINER_REMOTE}/hooks/pre-receive"

  run --separate-stderr gitflow worktree add release

  [ "$status" -eq 1 ]
  [[ "$stderr" == *"gitflow: error: could not push 'release/1.5.0' to 'origin'; the branch was kept locally, push it with 'git push -u origin release/1.5.0'" ]]
  [ "$(git -C "${CONTAINER_DIR}/release/1.5.0" symbolic-ref --short HEAD)" = release/1.5.0 ]
}

@test "add release <version> attaches the existing branch without bumping" {
  gitflow worktree add release >/dev/null 2>&1
  git worktree remove "${CONTAINER_DIR}/release/1.5.0"
  git branch --quiet -D release/1.5.0
  local remote_tip
  remote_tip="$(remote_git rev-parse release/1.5.0)"

  run --separate-stderr gitflow worktree add release 1.5.0 --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.base)" = null ]
  [ "$(json_value "$output" result.pushed)" = false ]
  [ "$(remote_git rev-parse release/1.5.0)" = "$remote_tip" ]
  [ "$(git -C "${CONTAINER_DIR}/release/1.5.0" rev-parse HEAD)" = "$remote_tip" ]
}

@test "add release <version> of a missing branch suggests the form without a version" {
  run --separate-stderr gitflow worktree add release 9.9.9

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: branch 'release/9.9.9' not found locally or on 'origin'; to start a new release run 'gitflow worktree add release'" ]
}

@test "add release rejects invalid option combinations" {
  run --separate-stderr gitflow worktree add release --major --version 1.6.0
  [ "$status" -eq 2 ]
  [ "$stderr" = "gitflow: error: --major and --version are mutually exclusive" ]

  run --separate-stderr gitflow worktree add hotfix --major
  [ "$status" -eq 2 ]

  run --separate-stderr gitflow worktree add release 1.5.0 --major
  [ "$status" -eq 2 ]
}
