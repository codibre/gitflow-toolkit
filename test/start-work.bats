#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
}

assert_no_branch() {
  run git show-ref --verify --quiet "refs/heads/$1"
  [ "$status" -ne 0 ]
}

push_commit_to_remote_develop() {
  local other="${BATS_TEST_TMPDIR}/other"
  git clone --quiet --branch develop "${SCENARIO_REMOTE}" "$other"
  (
    cd "$other" || exit 1
    printf 'ahead\n' >ahead.txt
    git add ahead.txt
    git commit --quiet -m "chore: move develop ahead"
    git push --quiet origin develop
  )
}

@test "start feat creates feat/<name> from origin/develop and checks it out" {
  create_scenario

  run --separate-stderr gitflow start feat login-form

  [ "$status" -eq 0 ]
  [ "$output" = "Switched to a new branch 'feat/login-form' from 'origin/develop'" ]
  [ -z "$stderr" ]
  [ "$(git symbolic-ref --short HEAD)" = "feat/login-form" ]
  [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/develop)" ]
}

@test "start does not push nor set an upstream for the work branch" {
  create_scenario

  run --separate-stderr gitflow start feat login-form

  [ "$status" -eq 0 ]
  [ -z "$(git ls-remote --heads origin feat/login-form)" ]
  run git rev-parse --abbrev-ref --symbolic-full-name '@{upstream}'
  [ "$status" -ne 0 ]
}

@test "start branches from remote develop even when local develop is behind" {
  create_scenario
  push_commit_to_remote_develop
  local stale_develop
  stale_develop="$(git rev-parse develop)"

  run --separate-stderr gitflow start feat ahead

  [ "$status" -eq 0 ]
  [ "$(git rev-parse develop)" = "$stale_develop" ]
  [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/develop)" ]
  [ "$(git rev-parse HEAD)" != "$stale_develop" ]
  [ -f ahead.txt ]
}

@test "start bugfix, chore and docs use their own prefix" {
  create_scenario

  local type
  for type in bugfix chore docs; do
    git switch --quiet main
    run --separate-stderr gitflow start "$type" item-1.2_x
    [ "$status" -eq 0 ]
    [ "$output" = "Switched to a new branch '${type}/item-1.2_x' from 'origin/develop'" ]
    [ "$(git symbolic-ref --short HEAD)" = "${type}/item-1.2_x" ]
    [ "$(git rev-parse HEAD)" = "$(git rev-parse origin/develop)" ]
  done
}

@test "unknown type exits 2 listing the accepted types" {
  create_scenario

  run --separate-stderr gitflow start feature login-form

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: unknown type 'feature'; accepted types: feat, bugfix, chore, docs, release, hotfix" ]
  assert_no_branch feature/login-form
}

@test "missing type exits 2 listing the accepted types" {
  run --separate-stderr gitflow start

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: missing type; accepted types: feat, bugfix, chore, docs, release, hotfix" ]
}

@test "missing name exits 2" {
  create_scenario

  run --separate-stderr gitflow start feat

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: usage: gitflow start feat <name>" ]
}

@test "extra arguments exit 2 and create nothing" {
  create_scenario

  run --separate-stderr gitflow start feat login form

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: usage: gitflow start feat <name>" ]
  assert_no_branch feat/login
}

@test "name not matching the pattern exits 2 explaining the rule" {
  create_scenario

  local name
  for name in Login-Form -login 'login form' _x .x 'feat/x' ''; do
    run --separate-stderr gitflow start feat "$name"
    [ "$status" -eq 2 ]
    [ -z "$output" ]
    [ "$stderr" = "gitflow: error: invalid name '${name}': must match ^[a-z0-9][a-z0-9._-]*\$ and be a valid git branch name" ]
  done
  [ -z "$(git for-each-ref refs/heads/feat)" ]
}

@test "name rejected by git check-ref-format exits 2 and creates nothing" {
  create_scenario

  local name
  for name in a..b x.lock trailing.; do
    run --separate-stderr gitflow start feat "$name"
    [ "$status" -eq 2 ]
    [ -z "$output" ]
    [ "$stderr" = "gitflow: error: invalid name '${name}': must match ^[a-z0-9][a-z0-9._-]*\$ and be a valid git branch name" ]
  done
  [ -z "$(git for-each-ref refs/heads/feat)" ]
}

@test "existing local branch exits 1 and keeps the current branch" {
  create_scenario
  git branch --quiet feat/login-form main

  run --separate-stderr gitflow start feat login-form

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: branch 'feat/login-form' already exists locally" ]
  [ "$(git symbolic-ref --short HEAD)" = "main" ]
}

@test "existing remote branch exits 1 and creates nothing" {
  create_scenario
  git push --quiet origin main:refs/heads/feat/login-form

  run --separate-stderr gitflow start feat login-form

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: branch 'feat/login-form' already exists on 'origin'" ]
  assert_no_branch feat/login-form
}

@test "dirty working tree exits 1 and creates nothing" {
  create_scenario
  printf 'changed\n' >>README.md

  run --separate-stderr gitflow start feat login-form

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: working tree has uncommitted or untracked changes; commit or stash them first" ]
  assert_no_branch feat/login-form
}

@test "missing develop on the remote exits 1 naming it" {
  create_scenario
  git push --quiet origin --delete develop

  run --separate-stderr gitflow start feat login-form

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: branch 'origin/develop' not found; create 'develop' on 'origin' first" ]
  assert_no_branch feat/login-form
}

@test "config develop_branch and remote overrides are honoured" {
  create_scenario
  git remote rename origin upstream
  git push --quiet upstream main:refs/heads/dev
  printf 'develop_branch=dev\nremote=upstream\n' >.gitflow-toolkit
  git add .gitflow-toolkit
  git commit --quiet -m "chore: configure gitflow"

  run --separate-stderr gitflow start feat login-form

  [ "$status" -eq 0 ]
  [ "$output" = "Switched to a new branch 'feat/login-form' from 'upstream/dev'" ]
  [ -z "$stderr" ]
  [ "$(git symbolic-ref --short HEAD)" = "feat/login-form" ]
  [ "$(git rev-parse HEAD)" = "$(git rev-parse upstream/dev)" ]
}

@test "fetch failure exits 1 and creates nothing" {
  create_scenario
  git remote set-url origin "${BATS_TEST_TMPDIR}/missing.git"

  run --separate-stderr gitflow start feat login-form

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [[ "$stderr" == *"gitflow: error: could not fetch from 'origin'" ]]
  assert_no_branch feat/login-form
}

@test "outside a git repository exits 1" {
  export GIT_CEILING_DIRECTORIES="${BATS_TEST_TMPDIR}"
  mkdir "${BATS_TEST_TMPDIR}/plain"
  cd "${BATS_TEST_TMPDIR}/plain"

  run --separate-stderr gitflow start feat login-form

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: not inside a git work tree" ]
}

@test "missing remote exits 1 naming it" {
  create_scenario
  git remote remove origin

  run --separate-stderr gitflow start feat login-form

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: remote 'origin' not found" ]
  assert_no_branch feat/login-form
}

@test "start feat --json reports the created branch" {
  create_scenario

  run --separate-stderr gitflow start feat login-form --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" command)" = '"start"' ]
  [ "$(json_value "$output" ok)" = true ]
  [ "$(json_value "$output" result)" = '{"branch":"feat/login-form","type":"feat","base":"origin/develop","pushed":false}' ]
  [ "$stderr" = "Switched to a new branch 'feat/login-form' from 'origin/develop'" ]
  [ "$(git symbolic-ref --short HEAD)" = "feat/login-form" ]
}

@test "start docs --json reports the type of the branch" {
  create_scenario

  run --separate-stderr gitflow start docs readme --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.type)" = '"docs"' ]
  [ "$(json_value "$output" result.branch)" = '"docs/readme"' ]
}

@test "start feat --json on an existing branch reports the failure" {
  create_scenario
  git branch --quiet feat/login-form

  run --separate-stderr gitflow start feat login-form --json

  [ "$status" -eq 1 ]
  [ "$(json_value "$output" ok)" = false ]
  [ "$(json_value "$output" error.message)" = "\"branch 'feat/login-form' already exists locally\"" ]
  [ "$(json_value "$output" result.branch)" = '"feat/login-form"' ]
}
