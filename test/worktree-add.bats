#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  export GIT_CEILING_DIRECTORIES="${BATS_TEST_TMPDIR}"
}

# Pushes a commit to the remote develop branch from a throwaway clone.
advance_remote_develop() {
  local other="${BATS_TEST_TMPDIR}/other"
  git clone --quiet --branch develop "${CONTAINER_REMOTE}" "$other"
  (
    cd "$other" || exit 1
    printf 'ahead\n' >ahead.txt
    git add ahead.txt
    git commit --quiet -m "chore: move develop ahead"
    git push --quiet origin develop
  )
  rm -rf "$other"
}

@test "add feat creates the branch from the remote develop in a new worktree" {
  create_container
  advance_remote_develop
  printf 'local change\n' >>README.md
  local develop_head before
  develop_head="$(git rev-parse HEAD)"
  before="$(git status --porcelain)"

  run --separate-stderr gitflow worktree add feat login-form

  [ "$status" -eq 0 ]
  [ "$output" = "${CONTAINER_DIR}/feat/login-form" ]
  [ "$stderr" = "Created 'feat/login-form' from 'origin/develop' in a new worktree." ]
  [ "$(git -C "${CONTAINER_DIR}/feat/login-form" symbolic-ref --short HEAD)" = feat/login-form ]
  [ "$(git rev-parse feat/login-form)" = "$(git rev-parse origin/develop)" ]
  run git rev-parse --abbrev-ref feat/login-form@{upstream}
  [ "$status" -ne 0 ]
  [ "$(git rev-parse HEAD)" = "$develop_head" ]
  [ "$(git symbolic-ref --short HEAD)" = develop ]
  [ "$(git status --porcelain)" = "$before" ]
}

@test "add accepts every work type and the <type>/<name> form" {
  create_container
  local type
  for type in bugfix chore docs; do
    run --separate-stderr gitflow worktree add "${type}/x-1"
    [ "$status" -eq 0 ]
    [ "$output" = "${CONTAINER_DIR}/${type}/x-1" ]
    [ "$(git -C "$output" symbolic-ref --short HEAD)" = "${type}/x-1" ]
  done
}

@test "add runs from the container directory" {
  create_container
  cd "${CONTAINER_DIR}"

  run --separate-stderr gitflow worktree add feat from-root

  [ "$status" -eq 0 ]
  [ "$output" = "${CONTAINER_DIR}/feat/from-root" ]
  [ "$(git -C "$output" symbolic-ref --short HEAD)" = feat/from-root ]
}

@test "add attaches an existing local branch without changing it" {
  create_container
  git branch --quiet feat/existing HEAD
  git -C "${CONTAINER_DIR}/develop" commit --quiet --allow-empty -m "chore: move develop"
  local tip
  tip="$(git rev-parse feat/existing)"

  run --separate-stderr gitflow worktree add feat existing --json

  [ "$status" -eq 0 ]
  [ "$(git rev-parse feat/existing)" = "$tip" ]
  [ "$(json_value "$output" result.base)" = null ]
  [ "$(json_value "$output" result.created)" = true ]
  [ "$(git -C "${CONTAINER_DIR}/feat/existing" symbolic-ref --short HEAD)" = feat/existing ]
}

@test "add tracks a branch that exists only on the remote" {
  create_container
  git push --quiet origin origin/develop:refs/heads/feat/shared
  git fetch --quiet origin

  run --separate-stderr gitflow worktree add feat shared

  [ "$status" -eq 0 ]
  [ "$(git rev-parse --abbrev-ref feat/shared@{upstream})" = origin/feat/shared ]
}

@test "add refuses a branch checked out in another worktree" {
  create_container
  git worktree add --quiet -b feat/busy "${BATS_TEST_TMPDIR}/elsewhere" origin/develop
  local elsewhere
  elsewhere="$(cd -P "${BATS_TEST_TMPDIR}/elsewhere" && pwd)"

  run --separate-stderr gitflow worktree add feat busy

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: branch 'feat/busy' is already checked out in '${elsewhere}'" ]
}

@test "add refuses a target path that exists and is not a worktree" {
  create_container
  mkdir -p "${CONTAINER_DIR}/feat/taken"

  run --separate-stderr gitflow worktree add feat taken

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: '${CONTAINER_DIR}/feat/taken' already exists and is not a worktree of this repository" ]
  run git show-ref --verify --quiet refs/heads/feat/taken
  [ "$status" -ne 0 ]
}

@test "add again on the same worktree succeeds without creating anything" {
  create_container
  gitflow worktree add feat again >/dev/null 2>&1

  run --separate-stderr gitflow worktree add feat again --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.created)" = false ]
  [ "$(json_text "$output" result.path)" = "${CONTAINER_DIR}/feat/again" ]
}

@test "add refuses a target path registered for another branch" {
  create_container
  git worktree add --quiet -b chore/other "${CONTAINER_DIR}/feat/mixed" origin/develop

  run --separate-stderr gitflow worktree add feat mixed

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: '${CONTAINER_DIR}/feat/mixed' is a worktree of 'chore/other', not of 'feat/mixed'" ]
}

@test "add refuses a registered target whose directory is missing" {
  create_container
  git worktree add --quiet -b feat/gone "${CONTAINER_DIR}/feat/gone" origin/develop
  rm -rf "${CONTAINER_DIR}/feat/gone"

  run --separate-stderr gitflow worktree add feat gone

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: '${CONTAINER_DIR}/feat/gone' is a registered worktree whose directory is missing; run 'git worktree prune' first" ]
}

@test "add refuses a path nested inside another worktree" {
  create_scenario
  printf 'worktree_root=work/trees\n' >.gitflow-toolkit
  local work
  work="$(git rev-parse --show-toplevel)"

  run --separate-stderr gitflow worktree add feat nested

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: '${work}/trees/feat/nested' is inside the worktree '${work}'; nested worktrees are not supported" ]
}

@test "add in a clone creates the worktree in the sibling .worktrees directory" {
  create_scenario
  local parent
  parent="$(cd -P "${SCENARIO_WORK}/.." && pwd)"

  run --separate-stderr gitflow worktree add feat in-clone

  [ "$status" -eq 0 ]
  [ "$output" = "${parent}/work.worktrees/feat/in-clone" ]
  [ "$(git symbolic-ref --short HEAD)" = main ]
}

@test "add validates the type and name as start does" {
  create_container

  run --separate-stderr gitflow worktree add spike x
  [ "$status" -eq 2 ]
  [ "$stderr" = "gitflow: error: unknown type 'spike'; accepted types: feat, bugfix, chore, docs, release, hotfix" ]

  run --separate-stderr gitflow worktree add feat Bad_Name
  [ "$status" -eq 2 ]
  [ "$stderr" = "gitflow: error: invalid name 'Bad_Name': must match ^[a-z0-9][a-z0-9._-]*\$ and be a valid git branch name" ]
  [ -z "$(git worktree list --porcelain | grep Bad_Name)" ]
}

@test "add fails when the fetch fails" {
  create_container
  mv "${CONTAINER_REMOTE}" "${CONTAINER_REMOTE}.moved"

  run --separate-stderr gitflow worktree add feat offline

  [ "$status" -eq 1 ]
  [[ "$stderr" == *"gitflow: error: could not fetch from 'origin'" ]]
  [ ! -e "${CONTAINER_DIR}/feat/offline" ]
}

@test "add fails when the remote develop branch is missing" {
  create_container
  git push --quiet origin --delete develop
  git fetch --quiet --prune origin

  run --separate-stderr gitflow worktree add feat nobase

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: branch 'origin/develop' not found; create 'develop' on 'origin' first" ]
}

@test "add --json reports the new worktree" {
  create_container

  run --separate-stderr gitflow worktree add feat json-out --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" command)" = '"worktree add"' ]
  [ "$(json_value "$output" ok)" = true ]
  [ "$(json_text "$output" result.path)" = "${CONTAINER_DIR}/feat/json-out" ]
  [ "$(json_value "$output" result.branch)" = '"feat/json-out"' ]
  [ "$(json_value "$output" result.type)" = '"feat"' ]
  [ "$(json_value "$output" result.name)" = '"json-out"' ]
  [ "$(json_value "$output" result.base)" = '"origin/develop"' ]
  [ "$(json_value "$output" result.created)" = true ]
}
