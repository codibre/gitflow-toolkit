#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  export GIT_CEILING_DIRECTORIES="${BATS_TEST_TMPDIR}"
  git config --global protocol.file.allow always
  create_container
}

# Commits the files given as arguments on develop (from the develop
# worktree) and pushes develop.
publish_develop() {
  git -C "${CONTAINER_DIR}/develop" add -- "$@"
  git -C "${CONTAINER_DIR}/develop" commit --quiet -m "chore: setup"
  git -C "${CONTAINER_DIR}/develop" push --quiet origin develop
}

# Adds a submodule pinned at its first commit while the submodule's own
# history already has a second one. SUB_PINNED is the pinned commit.
add_pinned_submodule() {
  local sub="${BATS_TEST_TMPDIR}/sub.git" seed="${BATS_TEST_TMPDIR}/sub-seed"
  git init --quiet --bare "$sub"
  git init --quiet "$seed"
  git -C "$seed" commit --quiet --allow-empty -m "first"
  SUB_PINNED="$(git -C "$seed" rev-parse HEAD)"
  git -C "$seed" push --quiet "$sub" HEAD:main
  git -C "${CONTAINER_DIR}/develop" submodule add --quiet "$sub" lib/sub
  git -C "$seed" commit --quiet --allow-empty -m "second"
  git -C "$seed" push --quiet "$sub" HEAD:main
  publish_develop .gitmodules lib/sub
}

# Writes an executable repository hook on develop and declares it.
publish_repo_hook() {
  mkdir -p "${CONTAINER_DIR}/develop/scripts"
  printf '#!/usr/bin/env bash\n%s\n' "$1" >"${CONTAINER_DIR}/develop/scripts/bootstrap"
  chmod +x "${CONTAINER_DIR}/develop/scripts/bootstrap"
  printf 'worktree_post_create=scripts/bootstrap\n' >"${CONTAINER_DIR}/develop/.gitflow-toolkit"
  publish_develop scripts/bootstrap .gitflow-toolkit
}

@test "submodules are initialized at the commit pinned on the branch" {
  add_pinned_submodule

  run --separate-stderr gitflow worktree add feat with-sub --json

  [ "$status" -eq 0 ]
  [ "$(git -C "${CONTAINER_DIR}/feat/with-sub/lib/sub" rev-parse HEAD)" = "$SUB_PINNED" ]
  [ "$(json_value "$output" result.bootstrap.submodules)" = '"ran"' ]
}

@test "without .gitmodules there is nothing to initialize" {
  run --separate-stderr gitflow worktree add feat no-sub --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.bootstrap)" = '{"submodules":"none","repoHook":"none","userHook":"none"}' ]
}

@test "worktree_submodules=never skips the submodules" {
  add_pinned_submodule
  printf 'worktree_submodules=never\n' >"${CONTAINER_DIR}/develop/.gitflow-toolkit"

  run --separate-stderr gitflow worktree add feat never --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.bootstrap.submodules)" = '"skipped"' ]
  [ -z "$(ls -A "${CONTAINER_DIR}/feat/never/lib/sub")" ]
}

@test "--no-bootstrap skips submodules and hooks" {
  add_pinned_submodule
  git config --global gitflow.worktreePostCreate 'touch user-hook-ran'

  run --separate-stderr gitflow worktree add feat bare-tree --no-bootstrap --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.bootstrap)" = '{"submodules":"skipped","repoHook":"none","userHook":"skipped"}' ]
  [ ! -e "${CONTAINER_DIR}/feat/bare-tree/user-hook-ran" ]
}

@test "a failed submodule update keeps the worktree and running add again resumes" {
  add_pinned_submodule
  mv "${BATS_TEST_TMPDIR}/sub.git" "${BATS_TEST_TMPDIR}/sub.moved"

  run --separate-stderr gitflow worktree add feat resume

  [ "$status" -eq 1 ]
  [[ "$stderr" == *"gitflow: error: the submodule update failed; the worktree was kept at '${CONTAINER_DIR}/feat/resume'. Resume with 'gitflow worktree add feat resume', or remove it with 'gitflow worktree remove feat resume --force'" ]]
  [ -d "${CONTAINER_DIR}/feat/resume" ]

  mv "${BATS_TEST_TMPDIR}/sub.moved" "${BATS_TEST_TMPDIR}/sub.git"
  run --separate-stderr gitflow worktree add feat resume --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.created)" = false ]
  [ "$(git -C "${CONTAINER_DIR}/feat/resume/lib/sub" rev-parse HEAD)" = "$SUB_PINNED" ]
}

@test "the user hook runs in the new worktree with the documented environment" {
  git config --global gitflow.worktreePostCreate \
    'printf "%s|%s|%s|%s|%s|%s|%s\n" "$PWD" "$GITFLOW_WORKTREE_PATH" "$GITFLOW_BRANCH" "$GITFLOW_TYPE" "$GITFLOW_NAME" "$GITFLOW_BASE" "$GITFLOW_LAYOUT" >env.txt; echo hook-output'

  run --separate-stderr gitflow worktree add feat envs

  [ "$status" -eq 0 ]
  [ "$output" = "${CONTAINER_DIR}/feat/envs" ]
  [[ "$stderr" == *"hook-output"* ]]
  [ "$(cat "${CONTAINER_DIR}/feat/envs/env.txt")" = "${CONTAINER_DIR}/feat/envs|${CONTAINER_DIR}/feat/envs|feat/envs|feat|envs|origin/develop|container" ]
}

@test "an untrusted repository hook is skipped with a hint" {
  publish_repo_hook 'touch repo-hook-ran'

  run --separate-stderr gitflow worktree add feat untrusted --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.bootstrap.repoHook)" = '"untrusted"' ]
  [ "$(json_value "$output" warnings.0)" = "\"skipped the repository hook 'scripts/bootstrap': this repository is not trusted; trust it with 'git config gitflow.trustHooks true' or pass --trust-hooks\"" ]
  [ ! -e "${CONTAINER_DIR}/feat/untrusted/repo-hook-ran" ]
}

@test "--trust-hooks runs the repository hook once" {
  publish_repo_hook 'touch repo-hook-ran'

  run --separate-stderr gitflow worktree add feat trusted-once --trust-hooks --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.bootstrap.repoHook)" = '"ran"' ]
  [ -e "${CONTAINER_DIR}/feat/trusted-once/repo-hook-ran" ]
}

@test "gitflow.trustHooks=true trusts the repository; the repository hook runs before the user hook" {
  publish_repo_hook 'echo repo >>order.txt'
  git config gitflow.trustHooks true
  git config --global gitflow.worktreePostCreate 'echo user >>order.txt'

  run --separate-stderr gitflow worktree add feat ordered

  [ "$status" -eq 0 ]
  [ "$(cat "${CONTAINER_DIR}/feat/ordered/order.txt")" = "repo
user" ]
}

@test "a failing hook keeps the worktree; running add again reruns the hooks" {
  git config --global gitflow.worktreePostCreate '[ -e ../../marker ] || { touch ../../marker; exit 3; }; touch done.txt'

  run --separate-stderr gitflow worktree add feat flaky --json

  [ "$status" -eq 1 ]
  [ "$(json_value "$output" result.bootstrap.userHook)" = '"failed"' ]
  [ "$(json_text "$output" result.path)" = "${CONTAINER_DIR}/feat/flaky" ]
  [ -d "${CONTAINER_DIR}/feat/flaky" ]

  run --separate-stderr gitflow worktree add feat flaky
  [ "$status" -eq 0 ]
  [ -e "${CONTAINER_DIR}/feat/flaky/done.txt" ]
}

@test "--no-hooks skips both hooks" {
  publish_repo_hook 'touch repo-hook-ran'
  git config --global gitflow.worktreePostCreate 'touch user-hook-ran'

  run --separate-stderr gitflow worktree add feat hookless --no-hooks --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.bootstrap.repoHook)" = '"skipped"' ]
  [ "$(json_value "$output" result.bootstrap.userHook)" = '"skipped"' ]
  [ ! -e "${CONTAINER_DIR}/feat/hookless/user-hook-ran" ]

  run --separate-stderr gitflow worktree add feat x --no-hooks --trust-hooks
  [ "$status" -eq 2 ]
}

@test "a missing or non-executable repository hook fails naming the path" {
  printf 'worktree_post_create=scripts/missing\n' >"${CONTAINER_DIR}/develop/.gitflow-toolkit"

  run --separate-stderr gitflow worktree add feat missing-hook --trust-hooks

  [ "$status" -eq 1 ]
  [[ "$stderr" == *"gitflow: error: the repository hook '${CONTAINER_DIR}/feat/missing-hook/scripts/missing' is missing or not executable; the worktree was kept at '${CONTAINER_DIR}/feat/missing-hook'."* ]]
}

@test "release worktrees are bootstrapped after the push" {
  printf '1.0.0\n' >"${CONTAINER_DIR}/develop/VERSION"
  publish_develop VERSION
  git config --global gitflow.worktreePostCreate 'git rev-parse --abbrev-ref @{upstream} >upstream.txt'

  run --separate-stderr gitflow worktree add release

  [ "$status" -eq 0 ]
  [ "$(cat "${CONTAINER_DIR}/release/1.1.0/upstream.txt")" = origin/release/1.1.0 ]
}
