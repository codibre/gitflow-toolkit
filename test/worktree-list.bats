#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  export GIT_CEILING_DIRECTORIES="${BATS_TEST_TMPDIR}"
}

# A container with develop (current), feat/dirty with a change, and
# feat/gone whose directory was deleted.
create_listed_container() {
  create_container
  git worktree add --quiet -b feat/dirty "${CONTAINER_DIR}/feat/dirty" origin/develop
  printf 'x\n' >"${CONTAINER_DIR}/feat/dirty/new.txt"
  git worktree add --quiet -b feat/gone "${CONTAINER_DIR}/feat/gone" origin/develop
  rm -rf "${CONTAINER_DIR}/feat/gone"
}

@test "list prints the layout and one line per worktree with its state" {
  create_listed_container

  run --separate-stderr gitflow worktree list

  [ "$status" -eq 0 ]
  [ "${lines[0]}" = "Layout: container (worktree root: ${CONTAINER_DIR})" ]
  [ "${#lines[@]}" -eq 4 ]
  [[ "${lines[1]}" =~ ^\*\ develop\ +develop\ +clean\ +${CONTAINER_DIR}/develop$ ]]
  [[ "${lines[2]}" =~ ^\ \ feat/dirty\ +feat\ +dirty\ +${CONTAINER_DIR}/feat/dirty$ ]]
  [[ "${lines[3]}" =~ ^\ \ feat/gone\ +feat\ +prunable\ +${CONTAINER_DIR}/feat/gone$ ]]
}

@test "list marks detached and locked worktrees" {
  create_container
  git worktree add --quiet --detach "${CONTAINER_DIR}/detached" origin/develop
  git worktree lock --reason "on a usb disk" "${CONTAINER_DIR}/detached"

  run --separate-stderr gitflow worktree list

  [ "$status" -eq 0 ]
  local line
  line="$(printf '%s\n' "$output" | grep "${CONTAINER_DIR}/detached\$")"
  [[ "$line" =~ ^\ \ \(detached\)\ +detached\ +clean,detached,locked\ +${CONTAINER_DIR}/detached$ ]]
}

@test "list --json reports the layout and every worktree" {
  create_listed_container
  cd "${CONTAINER_DIR}"

  run --separate-stderr gitflow worktree list --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" command)" = '"worktree list"' ]
  [ "$(json_value "$output" result.layout.kind)" = '"container"' ]
  [ "$(json_text "$output" result.layout.commonDir)" = "${CONTAINER_DIR}/.bare" ]
  [ "$(json_text "$output" result.layout.containerDir)" = "${CONTAINER_DIR}" ]
  [ "$(json_text "$output" result.layout.worktreeRoot)" = "${CONTAINER_DIR}" ]
  [ "$(json_value "$output" result.layout.worktreeCount)" = 3 ]

  [ "$(json_text "$output" result.worktrees.0.path)" = "${CONTAINER_DIR}/develop" ]
  [ "$(json_value "$output" result.worktrees.0.branch)" = '"develop"' ]
  [ "$(json_value "$output" result.worktrees.0.branchType)" = '"develop"' ]
  [ "$(json_text "$output" result.worktrees.0.head)" = "$(git -C "${CONTAINER_DIR}/develop" rev-parse HEAD)" ]
  [ "$(json_value "$output" result.worktrees.0.main)" = false ]
  [ "$(json_value "$output" result.worktrees.0.current)" = false ]
  [ "$(json_value "$output" result.worktrees.0.dirty)" = false ]
  [ "$(json_value "$output" result.worktrees.0.locked)" = false ]

  [ "$(json_value "$output" result.worktrees.1.branchType)" = '"feat"' ]
  [ "$(json_value "$output" result.worktrees.1.dirty)" = true ]
  [ "$(json_value "$output" result.worktrees.2.prunable)" = true ]
  [ "$(json_value "$output" result.worktrees.2.dirty)" = null ]
}

@test "list --json in a clone marks the main and the current worktree" {
  create_scenario
  git worktree add --quiet -b feat/side "${BATS_TEST_TMPDIR}/side" origin/develop
  cd "${BATS_TEST_TMPDIR}/side"

  run --separate-stderr gitflow worktree list --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.layout.kind)" = '"clone"' ]
  [ "$(json_value "$output" result.layout.worktreeCount)" = 2 ]
  run json_value "$output" result.layout.containerDir
  [ "$status" -ne 0 ]
  run --separate-stderr gitflow worktree list --json
  [ "$(json_value "$output" result.worktrees.0.main)" = true ]
  [ "$(json_value "$output" result.worktrees.0.current)" = false ]
  [ "$(json_value "$output" result.worktrees.1.main)" = false ]
  [ "$(json_value "$output" result.worktrees.1.current)" = true ]
}

@test "list --json reports a lock reason" {
  create_container
  git worktree add --quiet -b feat/locked "${CONTAINER_DIR}/feat/locked" origin/develop
  git worktree lock --reason "keep" "${CONTAINER_DIR}/feat/locked"

  run --separate-stderr gitflow worktree list --json

  [ "$(json_value "$output" result.worktrees.1.locked)" = '"keep"' ]
}

@test "list neither fetches nor changes anything" {
  create_listed_container
  mv "${CONTAINER_REMOTE}" "${CONTAINER_REMOTE}.moved"
  local refs
  refs="$(git for-each-ref)"

  run --separate-stderr gitflow worktree list

  [ "$status" -eq 0 ]
  [ "$(git for-each-ref)" = "$refs" ]
  [ -n "$(git worktree list --porcelain | grep 'feat/gone')" ]
}

@test "list with arguments is a usage error" {
  create_container

  run --separate-stderr gitflow worktree list extra

  [ "$status" -eq 2 ]
  [ "$stderr" = "gitflow: error: usage: gitflow worktree list" ]
}

@test "path prints a registered worktree wherever it is and exits 0" {
  create_container
  git worktree add --quiet -b feat/away "${BATS_TEST_TMPDIR}/away" origin/develop

  run --separate-stderr gitflow worktree path feat away

  [ "$status" -eq 0 ]
  [ "$output" = "$(cd -P "${BATS_TEST_TMPDIR}/away" && pwd)" ]

  run --separate-stderr gitflow worktree path feat away --json
  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.registered)" = true ]
}

@test "an unknown subcommand is a usage error" {
  create_container

  run --separate-stderr gitflow worktree move

  [ "$status" -eq 2 ]
  [ "$stderr" = "gitflow: error: unknown subcommand 'move'; accepted subcommands: add, list, path, remove" ]

  run --separate-stderr gitflow worktree
  [ "$status" -eq 2 ]
  [ "$stderr" = "gitflow: error: missing subcommand; accepted subcommands: add, list, path, remove" ]
}
