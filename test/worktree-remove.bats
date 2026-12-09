#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  export GIT_CEILING_DIRECTORIES="${BATS_TEST_TMPDIR}"
  create_container
}

# Adds feat/<name> with one commit in its worktree.
add_with_commit() {
  gitflow worktree add feat "$1" >/dev/null 2>&1
  git -C "${CONTAINER_DIR}/feat/$1" commit --quiet --allow-empty -m "feat: $1"
}

# Plays the host: merges feat/<name> into the remote develop with the given
# method (rebase: the patch is re-applied with a new SHA; squash: one new
# commit; ff: the same commits), then fetches.
merge_on_remote() {
  local name="$1" method="$2" other="${BATS_TEST_TMPDIR}/host"
  rm -rf "$other"
  git clone --quiet --branch develop "${CONTAINER_REMOTE}" "$other"
  git -C "$other" commit --quiet --allow-empty -m "chore: someone else"
  git -C "${CONTAINER_DIR}/feat/${name}" push --quiet origin "feat/${name}"
  git -C "$other" fetch --quiet origin
  case "$method" in
    ff)
      git -C "$other" reset --quiet --hard "origin/feat/${name}"
      git -C "$other" push --quiet -f origin develop
      ;;
    rebase)
      printf '%s\n' "$name" >"$other/${name}.txt"
      git -C "${CONTAINER_DIR}/feat/${name}" reset --quiet --hard HEAD~1
      printf '%s\n' "$name" >"${CONTAINER_DIR}/feat/${name}/${name}.txt"
      git -C "${CONTAINER_DIR}/feat/${name}" add "${name}.txt"
      git -C "${CONTAINER_DIR}/feat/${name}" commit --quiet -m "feat: ${name} file"
      git -C "$other" add "${name}.txt"
      git -C "$other" commit --quiet -m "feat: ${name} file"
      git -C "$other" push --quiet origin develop
      ;;
    squash)
      printf 'a\n' >"${CONTAINER_DIR}/feat/${name}/a.txt"
      git -C "${CONTAINER_DIR}/feat/${name}" add a.txt
      git -C "${CONTAINER_DIR}/feat/${name}" commit --quiet -m "feat: a"
      printf 'b\n' >"${CONTAINER_DIR}/feat/${name}/b.txt"
      git -C "${CONTAINER_DIR}/feat/${name}" add b.txt
      git -C "${CONTAINER_DIR}/feat/${name}" commit --quiet -m "feat: b"
      printf 'a\n' >"$other/a.txt"
      printf 'b\n' >"$other/b.txt"
      git -C "$other" add a.txt b.txt
      git -C "$other" commit --quiet -m "feat: squashed"
      git -C "$other" push --quiet origin develop
      ;;
  esac
  git fetch --quiet origin
}

@test "remove deletes a clean worktree whose branch is merged" {
  add_with_commit done
  merge_on_remote done ff

  run --separate-stderr gitflow worktree remove feat done

  [ "$status" -eq 0 ]
  [ ! -e "${CONTAINER_DIR}/feat" ]
  [ "$stderr" = "Removed the worktree '${CONTAINER_DIR}/feat/done'." ]
  git show-ref --verify --quiet refs/heads/feat/done
}

@test "remove recognizes a rebase merge" {
  add_with_commit rebased
  merge_on_remote rebased rebase

  run --separate-stderr gitflow worktree remove feat rebased --delete-branch --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.branchDeleted)" = true ]
  run git show-ref --verify --quiet refs/heads/feat/rebased
  [ "$status" -ne 0 ]
  [ -n "$(git --git-dir="${CONTAINER_REMOTE}" for-each-ref refs/heads/feat/rebased)" ]
}

@test "remove refuses a squash merge unless --force" {
  add_with_commit squashed
  merge_on_remote squashed squash

  run --separate-stderr gitflow worktree remove feat squashed
  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: 'feat/squashed' has commits not integrated into 'origin/develop'; use --force to remove it anyway" ]

  run --separate-stderr gitflow worktree remove feat squashed --force --delete-branch
  [ "$status" -eq 0 ]
  [ ! -e "${CONTAINER_DIR}/feat/squashed" ]
}

@test "remove refuses unmerged commits" {
  add_with_commit open

  run --separate-stderr gitflow worktree remove feat open

  [ "$status" -eq 1 ]
  [ -d "${CONTAINER_DIR}/feat/open" ]
}

@test "remove refuses uncommitted or untracked changes unless --force" {
  gitflow worktree add feat dirty >/dev/null 2>&1
  printf 'x\n' >"${CONTAINER_DIR}/feat/dirty/new.txt"

  run --separate-stderr gitflow worktree remove feat dirty
  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: '${CONTAINER_DIR}/feat/dirty' has uncommitted or untracked changes; commit them or use --force" ]

  run --separate-stderr gitflow worktree remove feat dirty --force
  [ "$status" -eq 0 ]
  [ ! -e "${CONTAINER_DIR}/feat/dirty" ]
}

@test "a branch without own commits counts as integrated" {
  gitflow worktree add feat empty >/dev/null 2>&1

  run --separate-stderr gitflow worktree remove feat empty --delete-branch

  [ "$status" -eq 0 ]
  run git show-ref --verify --quiet refs/heads/feat/empty
  [ "$status" -ne 0 ]
}

@test "remove refuses the develop worktree, the current directory and a locked worktree" {
  run --separate-stderr gitflow worktree remove develop
  [ "$status" -eq 2 ]

  gitflow worktree add feat here >/dev/null 2>&1
  cd "${CONTAINER_DIR}/feat/here"
  run --separate-stderr gitflow worktree remove feat here
  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: '${CONTAINER_DIR}/feat/here' contains the current directory; run the command from another directory" ]

  cd "${CONTAINER_DIR}"
  git --git-dir="${CONTAINER_GIT_DIR}" worktree lock --reason "keep me" "${CONTAINER_DIR}/feat/here"
  run --separate-stderr gitflow worktree remove feat here --force
  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: '${CONTAINER_DIR}/feat/here' is locked: keep me" ]
}

@test "remove refuses the main worktree of a clone" {
  create_scenario
  git switch --quiet -c feat/main-tree

  run --separate-stderr gitflow worktree remove feat main-tree --force

  [ "$status" -eq 1 ]
  [[ "$stderr" == *"is the main worktree"* ]]
}

@test "remove without a worktree for the branch fails" {
  run --separate-stderr gitflow worktree remove feat nothing

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: no worktree for 'feat/nothing'" ]
}

@test "remove fetches first and fails offline unless --offline" {
  gitflow worktree add feat offline >/dev/null 2>&1
  mv "${CONTAINER_REMOTE}" "${CONTAINER_REMOTE}.moved"

  run --separate-stderr gitflow worktree remove feat offline
  [ "$status" -eq 1 ]
  [[ "$stderr" == *"could not fetch from 'origin'" ]]

  run --separate-stderr gitflow worktree remove feat offline --offline
  [ "$status" -eq 0 ]
  [[ "$stderr" == "gitflow: warning: --offline: checking integration against the remote-tracking refs as they are"* ]]
}

@test "release worktrees are checked against the remote main" {
  printf '1.0.0\n' >VERSION
  git add VERSION
  git commit --quiet -m "chore: version"
  git push --quiet origin develop develop:main
  gitflow worktree add release >/dev/null 2>&1

  run --separate-stderr gitflow worktree remove release 1.1.0
  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: 'release/1.1.0' has commits not integrated into 'origin/main'; use --force to remove it anyway" ]

  git push --quiet origin release/1.1.0:main
  run --separate-stderr gitflow worktree remove release 1.1.0 --delete-branch
  [ "$status" -eq 0 ]
}

@test "remove works from the container directory and with submodules" {
  git config --global protocol.file.allow always
  local sub="${BATS_TEST_TMPDIR}/sub.git"
  git init --quiet --bare "$sub"
  git -C "${BATS_TEST_TMPDIR}" init --quiet sub-seed
  git -C "${BATS_TEST_TMPDIR}/sub-seed" commit --quiet --allow-empty -m first
  git -C "${BATS_TEST_TMPDIR}/sub-seed" push --quiet "$sub" HEAD:main
  git submodule add --quiet "$sub" lib/sub
  git commit --quiet -m "chore: submodule"
  git push --quiet origin develop
  gitflow worktree add feat with-sub >/dev/null 2>&1
  cd "${CONTAINER_DIR}"

  run --separate-stderr gitflow worktree remove feat with-sub

  [ "$status" -eq 0 ]
  [ ! -e "${CONTAINER_DIR}/feat/with-sub" ]
}
