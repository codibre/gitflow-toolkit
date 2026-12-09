#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  export GIT_CEILING_DIRECTORIES="${BATS_TEST_TMPDIR}"
}

# Prints the physical path of the scenario's main worktree parent.
clone_parent() {
  cd -P "${SCENARIO_WORK}/.." && pwd
}

assert_path() {
  [ "$status" -eq 1 ]
  [ "$output" = "$1" ]
}

@test "container: the path is the same from the develop worktree and the container directory" {
  create_container

  run --separate-stderr gitflow worktree path feat login
  assert_path "${CONTAINER_DIR}/feat/login"

  cd "${CONTAINER_DIR}"
  run --separate-stderr gitflow worktree path feat login
  assert_path "${CONTAINER_DIR}/feat/login"
}

@test "container: an intermediate directory of the container finds it" {
  create_container
  mkdir -p "${CONTAINER_DIR}/feat"
  cd "${CONTAINER_DIR}/feat"

  run --separate-stderr gitflow worktree path feat login

  assert_path "${CONTAINER_DIR}/feat/login"
}

@test "container: a linked worktree computes the same path" {
  create_container
  git worktree add --quiet -b bugfix/other "${CONTAINER_DIR}/bugfix/other" origin/develop
  cd "${CONTAINER_DIR}/bugfix/other"

  run --separate-stderr gitflow worktree path feat login

  assert_path "${CONTAINER_DIR}/feat/login"
}

@test "container: the bare directory may have another name behind a .git file" {
  create_container --git-file

  run --separate-stderr gitflow worktree path feat login
  assert_path "${CONTAINER_DIR}/feat/login"

  cd "${CONTAINER_DIR}"
  run --separate-stderr gitflow worktree path feat login
  assert_path "${CONTAINER_DIR}/feat/login"
}

@test "container: works with safe.bareRepository=explicit" {
  create_container --git-file
  git config --global safe.bareRepository explicit
  cd "${CONTAINER_DIR}"

  run --separate-stderr gitflow worktree path feat login

  assert_path "${CONTAINER_DIR}/feat/login"
}

@test "container: worktree_root and worktree_path from the develop worktree config" {
  create_container
  printf 'worktree_root=trees\nworktree_path={type}-{name}\n' >.gitflow-toolkit

  run --separate-stderr gitflow worktree path feat login

  assert_path "${CONTAINER_DIR}/trees/feat-login"
}

@test "container: the container directory reads the config from the remote develop branch" {
  create_container
  printf 'worktree_path=wt/{branch}\n' >.gitflow-toolkit
  git add .gitflow-toolkit
  git commit --quiet -m "chore: config"
  git push --quiet origin develop
  cd "${CONTAINER_DIR}"

  run --separate-stderr gitflow worktree path feat login

  assert_path "${CONTAINER_DIR}/wt/feat/login"
}

@test "clone: the default root is a sibling <clone>.worktrees directory" {
  create_scenario

  run --separate-stderr gitflow worktree path feat login

  assert_path "$(clone_parent)/work.worktrees/feat/login"
}

@test "clone: a linked worktree computes the same path" {
  create_scenario
  git worktree add --quiet -b bugfix/other "${BATS_TEST_TMPDIR}/elsewhere" origin/develop
  cd "${BATS_TEST_TMPDIR}/elsewhere"

  run --separate-stderr gitflow worktree path feat login

  assert_path "$(clone_parent)/work.worktrees/feat/login"
}

@test "clone: worktree_root is relative to the parent of the main worktree" {
  create_scenario
  printf 'worktree_root=trees\n' >.gitflow-toolkit

  run --separate-stderr gitflow worktree path feat login

  assert_path "$(clone_parent)/trees/feat/login"
}

@test "release and hotfix paths take a version as the name" {
  create_container

  run --separate-stderr gitflow worktree path release 1.5.0
  assert_path "${CONTAINER_DIR}/release/1.5.0"

  run --separate-stderr gitflow worktree path hotfix/1.4.3
  assert_path "${CONTAINER_DIR}/hotfix/1.4.3"
}

@test "an invalid type, name or version is a usage error" {
  create_container

  run --separate-stderr gitflow worktree path spike x
  [ "$status" -eq 2 ]
  [ "$stderr" = "gitflow: error: unknown type 'spike'; accepted types: feat, bugfix, chore, docs, release, hotfix" ]

  run --separate-stderr gitflow worktree path feat Bad
  [ "$status" -eq 2 ]
  [ "$stderr" = "gitflow: error: invalid name 'Bad': must match ^[a-z0-9][a-z0-9._-]*\$ and be a valid git branch name" ]

  run --separate-stderr gitflow worktree path release 1.5
  [ "$status" -eq 2 ]
  [ "$stderr" = "gitflow: error: invalid version '1.5' (expected X.Y.Z)" ]

  run --separate-stderr gitflow worktree path feat
  [ "$status" -eq 2 ]
  [ "$stderr" = "gitflow: error: usage: gitflow worktree path <type> <name>" ]
}

@test "outside a repository and a container exits 1" {
  mkdir "${BATS_TEST_TMPDIR}/plain"
  cd "${BATS_TEST_TMPDIR}/plain"

  run --separate-stderr gitflow worktree path feat login

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: not inside a git work tree" ]
}

@test "path --json reports the templated path and exits 0" {
  create_container

  run --separate-stderr gitflow worktree path feat login --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" command)" = '"worktree path"' ]
  [ "$(json_text "$output" result.path)" = "${CONTAINER_DIR}/feat/login" ]
  [ "$(json_value "$output" result.registered)" = false ]
}
