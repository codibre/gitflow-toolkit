#!/usr/bin/env bats
# A full cycle with worktrees only, driven from the container directory: the
# develop worktree is never switched. Host merges are simulated with plain
# git in a separate clone, following docs/merge-policy.md.

load helpers/common

setup() {
  common_setup
  export GIT_CEILING_DIRECTORIES="${BATS_TEST_TMPDIR}"
  export GH_STUB_LOG="${BATS_TEST_TMPDIR}/gh.log"
  STUB_BIN="${BATS_TEST_TMPDIR}/stub-bin"
  mkdir -p "$STUB_BIN"
  ln -s "${GITFLOW_ROOT}/test/helpers/gh-stub" "${STUB_BIN}/gh"
  export PATH="${STUB_BIN}:${PATH}"
  create_container
  printf '1.4.2\n' >VERSION
  git add VERSION
  git commit --quiet -m "chore: set version 1.4.2"
  git push --quiet origin develop develop:main
  HOST="${BATS_TEST_TMPDIR}/host"
  git clone --quiet "${CONTAINER_REMOTE}" "$HOST"
}

host() {
  git -C "$HOST" "$@"
}

# Rebase-merges <branch> into develop on the host.
host_rebase_merge() {
  host fetch --quiet origin
  host switch --quiet -C develop origin/develop
  host cherry-pick --quiet "origin/develop..origin/$1" >/dev/null
  host push --quiet origin develop
}

# Merges <branch> into <target> with a merge commit on the host.
host_merge_commit() {
  host fetch --quiet origin
  host switch --quiet -C "$2" "origin/$2"
  host merge --quiet --no-ff -m "Merge $1 into $2" "origin/$1"
  host push --quiet origin "$2"
}

@test "feature, release, tag and sync with worktrees only" {
  local develop_wt="${CONTAINER_DIR}/develop" path
  cd "${CONTAINER_DIR}"

  # Work branch in its own worktree, finished from it, rebase-merged, removed.
  path="$(gitflow worktree add feat login 2>/dev/null)"
  printf 'login\n' >"$path/login.txt"
  git -C "$path" add login.txt
  git -C "$path" commit --quiet -m "feat: add login form"
  (cd "$path" && gitflow finish >/dev/null 2>&1)
  host_rebase_merge feat/login
  run --separate-stderr gitflow worktree remove feat login --delete-branch
  [ "$status" -eq 0 ]

  # Release cut directly into a worktree, finished, merged with a merge commit.
  path="$(gitflow worktree add release 2>/dev/null)"
  [ "$path" = "${CONTAINER_DIR}/release/1.5.0" ]
  (cd "$path" && gitflow finish >/dev/null 2>&1)
  host_merge_commit release/1.5.0 main

  # Tag from a main worktree, back-merge from the develop worktree.
  git --git-dir="${CONTAINER_GIT_DIR}" fetch --quiet origin
  git --git-dir="${CONTAINER_GIT_DIR}" worktree add --quiet "${CONTAINER_DIR}/main" main
  git -C "${CONTAINER_DIR}/main" merge --quiet --ff-only origin/main
  (cd "${CONTAINER_DIR}/main" && gitflow tag >/dev/null 2>&1)
  [ -n "$(git --git-dir="${CONTAINER_REMOTE}" tag -l v1.5.0)" ]
  (cd "$develop_wt" && gitflow sync >/dev/null 2>&1)
  host_merge_commit main develop

  run --separate-stderr gitflow worktree remove release 1.5.0 --delete-branch
  [ "$status" -eq 0 ]

  [ "$(git -C "$develop_wt" symbolic-ref --short HEAD)" = develop ]
  [ "$(git --git-dir="${CONTAINER_REMOTE}" show develop:VERSION)" = 1.5.0 ]
  [ "$(git --git-dir="${CONTAINER_REMOTE}" show develop:login.txt)" = login ]
  [ ! -e "${CONTAINER_DIR}/feat" ]
  [ ! -e "${CONTAINER_DIR}/release" ]
}
