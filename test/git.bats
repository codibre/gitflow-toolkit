#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
}

run_git_lib() {
  local script="$1"
  shift
  run --separate-stderr "${GITFLOW_TEST_BASH:-bash}" -c \
    'set -euo pipefail; . "$GITFLOW_ROOT/lib/core.sh"; . "$GITFLOW_ROOT/lib/git.sh"; '"${script}" _ "$@"
}

conflict_on_feature_branch() {
  git switch --quiet -c topic
  printf 'topic\n' >README.md
  git commit --quiet -am "chore: topic change"
  git switch --quiet main
  printf 'main\n' >README.md
  git commit --quiet -am "chore: main change"
}

@test "git_assert_repo fails outside a git work tree" {
  mkdir "${BATS_TEST_TMPDIR}/plain"
  cd "${BATS_TEST_TMPDIR}/plain"
  export GIT_CEILING_DIRECTORIES="${BATS_TEST_TMPDIR}"

  run_git_lib 'git_assert_repo'

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: not inside a git work tree" ]
}

@test "git_assert_repo passes on a branch with nothing in progress" {
  create_scenario

  run_git_lib 'git_assert_repo'

  [ "$status" -eq 0 ]
  [ -z "$output" ]
  [ -z "$stderr" ]
}

@test "git_assert_repo fails on detached HEAD" {
  create_scenario
  git switch --quiet --detach HEAD

  run_git_lib 'git_assert_repo'

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: HEAD is detached; check out a branch first" ]
}

@test "git_assert_repo fails while a merge is in progress" {
  create_scenario
  conflict_on_feature_branch
  run git merge --quiet topic
  [ "$status" -ne 0 ]

  run_git_lib 'git_assert_repo'

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: a merge is in progress; finish or abort it first" ]
}

@test "git_assert_repo fails while a rebase is in progress" {
  create_scenario
  conflict_on_feature_branch
  git switch --quiet topic
  run git rebase --quiet main
  [ "$status" -ne 0 ]

  run_git_lib 'git_assert_repo'

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: a rebase is in progress; finish or abort it first" ]
}

@test "git_assert_repo fails while a cherry-pick is in progress" {
  create_scenario
  conflict_on_feature_branch
  run git cherry-pick topic
  [ "$status" -ne 0 ]

  run_git_lib 'git_assert_repo'

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: a cherry-pick is in progress; finish or abort it first" ]
}

@test "git_operation_in_progress prints nothing when no operation runs" {
  create_scenario

  run_git_lib 'git_operation_in_progress'

  [ "$status" -eq 0 ]
  [ -z "$output" ]
  [ -z "$stderr" ]
}

@test "git_operation_in_progress names the operation without failing" {
  create_scenario
  conflict_on_feature_branch
  run git merge --quiet topic
  [ "$status" -ne 0 ]

  run_git_lib 'git_operation_in_progress'
  [ "$status" -eq 0 ]
  [ "$output" = merge ]

  git merge --abort
  git switch --quiet topic
  run git rebase --quiet main
  [ "$status" -ne 0 ]

  run_git_lib 'git_operation_in_progress'
  [ "$status" -eq 0 ]
  [ "$output" = rebase ]
}

@test "git_assert_remote fails naming the missing remote" {
  create_scenario

  GF_REMOTE=upstream run_git_lib 'git_assert_remote'

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: remote 'upstream' not found" ]
}

@test "git_assert_remote passes for the default origin remote" {
  create_scenario

  run_git_lib 'git_assert_remote'

  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
}

@test "git_assert_clean fails on a modified tracked file" {
  create_scenario
  printf 'changed\n' >README.md

  run_git_lib 'git_assert_clean'

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: working tree has uncommitted or untracked changes; commit or stash them first" ]
}

@test "git_assert_clean fails on an untracked file" {
  create_scenario
  printf 'new\n' >notes.txt

  run_git_lib 'git_assert_clean'

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: working tree has uncommitted or untracked changes; commit or stash them first" ]
}

@test "git_assert_clean ignores files covered by .gitignore" {
  create_scenario
  printf 'build/\n' >.gitignore
  git add .gitignore
  git commit --quiet -m "chore: ignore build"
  mkdir build
  printf 'artifact\n' >build/out.txt

  run_git_lib 'git_assert_clean'

  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
}

@test "git_fetch fails instead of continuing with stale refs" {
  create_scenario
  git remote set-url origin "${BATS_TEST_TMPDIR}/missing.git"

  run_git_lib 'git_fetch'

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [[ "$stderr" == *"gitflow: error: could not fetch from 'origin'" ]]
}

@test "git_fetch updates remote branches, prunes deleted ones and fetches tags" {
  create_scenario
  git push --quiet origin main:release/1.0.0
  git fetch --quiet origin
  git push --quiet origin --delete release/1.0.0
  git push --quiet origin main:hotfix/1.0.1
  git -C "${SCENARIO_REMOTE}" tag 1.0.0 main

  run_git_lib 'git_fetch; git_remote_branch_exists hotfix/1.0.1 && echo hotfix; git_remote_branch_exists release/1.0.0 || echo pruned; git_tags ""'

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf 'hotfix\npruned\n1.0.0')" ]
  [ -z "$stderr" ]
}

@test "git_physical_dir prints the physical path of a directory" {
  mkdir -p "${BATS_TEST_TMPDIR}/real dir/sub"
  ln -s "${BATS_TEST_TMPDIR}/real dir" "${BATS_TEST_TMPDIR}/link"
  expected="$(cd "${BATS_TEST_TMPDIR}/real dir/sub" && pwd -P)"

  run_git_lib 'git_physical_dir "$1"' "${BATS_TEST_TMPDIR}/link/sub"

  [ "$status" -eq 0 ]
  [ "$output" = "$expected" ]
  [ -z "$stderr" ]
}

@test "git_physical_dir prints the Windows form where pwd -W works (MSYS)" {
  mkdir "${BATS_TEST_TMPDIR}/repo"

  # pwd -W is a builtin of MSYS bash only; stand in for it with a function.
  run_git_lib 'pwd() { if [ "${1-}" = -W ]; then printf "C:/msys%s\n" "$(builtin pwd -P)"; else builtin pwd "$@"; fi; }; git_physical_dir "$1"' \
    "${BATS_TEST_TMPDIR}/repo"

  [ "$status" -eq 0 ]
  [ "$output" = "C:/msys$(cd "${BATS_TEST_TMPDIR}/repo" && pwd -P)" ]
}

@test "git_physical_dir fails on a missing directory" {
  run_git_lib 'git_physical_dir "$1"' "${BATS_TEST_TMPDIR}/missing"

  [ "$status" -ne 0 ]
  [ -z "$output" ]
}

@test "git_current_branch prints the checked out branch" {
  create_scenario
  git switch --quiet develop

  run_git_lib 'git_current_branch'

  [ "$status" -eq 0 ]
  [ "$output" = "develop" ]
}

@test "branch existence checks are silent" {
  create_scenario
  git branch --quiet local-only

  run_git_lib 'for b in develop local-only nope; do
    if git_local_branch_exists "$b"; then echo "local $b"; fi
    if git_remote_branch_exists "$b"; then echo "remote $b"; fi
  done'

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf 'local develop\nremote develop\nlocal local-only')" ]
  [ -z "$stderr" ]
}

@test "git_remote_branches lists matching remote branches sorted without the remote prefix" {
  create_scenario
  git push --quiet origin main:release/1.2.0 main:release/1.10.0 main:hotfix/1.1.1 main:release-notes
  git fetch --quiet origin

  run_git_lib 'echo "[releases]"; git_remote_branches "release/*"; echo "[none]"; git_remote_branches "support/*"'

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '[releases]\nrelease/1.10.0\nrelease/1.2.0\n[none]')" ]
  [ -z "$stderr" ]
}

@test "git_tags lists tags starting with the prefix, unfiltered" {
  create_scenario
  git tag 1.0.0
  git tag v1.1.0
  git tag v2.0.0-rc.1
  git tag vnext

  run_git_lib 'echo "[v]"; git_tags v; echo "[all]"; git_tags ""'

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '[v]\nv1.1.0\nv2.0.0-rc.1\nvnext\n[all]\n1.0.0\nv1.1.0\nv2.0.0-rc.1\nvnext')" ]
}

@test "git_show_file writes the file content from a ref" {
  create_scenario
  git switch --quiet develop
  printf '1.4.0\n' >VERSION
  git add VERSION
  git commit --quiet -m "chore: add version"
  git push --quiet origin develop
  git switch --quiet main

  run_git_lib 'git_show_file origin/develop VERSION "$1"' "${BATS_TEST_TMPDIR}/out"

  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
  [ "$(cat "${BATS_TEST_TMPDIR}/out")" = "1.4.0" ]
  [ ! -e VERSION ]
}

@test "git_show_file fails when the path does not exist on the ref" {
  create_scenario

  run_git_lib 'git_show_file origin/develop package.json "$1"' "${BATS_TEST_TMPDIR}/out"

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: 'package.json' not found on 'origin/develop'" ]
}

@test "create, commit and push a new branch to the remote" {
  create_scenario
  printf 'unrelated\n' >scratch.txt

  run_git_lib 'git_create_branch release/1.1.0 origin/develop
    printf "1.1.0\n" >VERSION
    git_commit_paths "chore(release): 1.1.0" VERSION
    git_push_new release/1.1.0'

  [ "$status" -eq 0 ]
  [ -z "$output" ]
  [ "$(git rev-parse --abbrev-ref HEAD)" = "release/1.1.0" ]
  [ "$(git rev-parse --abbrev-ref '@{upstream}')" = "origin/release/1.1.0" ]
  [ "$(git -C "${SCENARIO_REMOTE}" log -1 --format=%s release/1.1.0)" = "chore(release): 1.1.0" ]
  [ "$(git -C "${SCENARIO_REMOTE}" show release/1.1.0:VERSION)" = "1.1.0" ]
  [ "$(git -C "${SCENARIO_REMOTE}" rev-parse release/1.1.0^)" = "$(git rev-parse origin/develop)" ]
  [ "$(git status --porcelain)" = "?? scratch.txt" ]
}

@test "git_push_new returns non-zero without exiting when the push fails" {
  create_scenario
  git switch --quiet -c feat/x
  git remote set-url origin "${BATS_TEST_TMPDIR}/missing.git"

  run_git_lib 'if git_push_new feat/x; then echo pushed; else echo "failed $?"; fi'

  [ "$status" -eq 0 ]
  [[ "$output" == "failed "* ]]
  [ "$output" != "failed 0" ]
  [ -n "$stderr" ]
}

@test "git_remote_web_url maps GitHub remotes to the web URL" {
  create_scenario
  local url
  for url in \
    git@github.com:acme/tool.git \
    git@github.com:acme/tool \
    ssh://git@github.com/acme/tool.git \
    https://github.com/acme/tool \
    https://github.com/acme/tool.git \
    https://user@github.com/acme/tool.git; do
    git remote set-url origin "$url"

    run_git_lib 'git_remote_web_url'

    [ "$status" -eq 0 ]
    [ "$output" = "https://github.com/acme/tool" ] || {
      echo "unexpected output for ${url}: ${output}"
      return 1
    }
  done
}

@test "git_remote_web_url prints nothing for other hosts and local paths" {
  create_scenario
  local url
  for url in \
    git@gitlab.com:acme/tool.git \
    https://gitlab.com/acme/tool.git \
    https://github.com.evil.example/acme/tool.git \
    https://evil.example/@github.com/acme/tool.git \
    "${SCENARIO_REMOTE}"; do
    git remote set-url origin "$url"

    run_git_lib 'git_remote_web_url'

    [ "$status" -eq 0 ]
    [ -z "$output" ] || {
      echo "unexpected output for ${url}: ${output}"
      return 1
    }
    [ -z "$stderr" ]
  done
}

@test "remote helpers honour GF_REMOTE" {
  create_scenario
  git remote rename origin upstream
  git push --quiet upstream main:release/2.0.0

  GF_REMOTE=upstream run_git_lib 'git_assert_remote; git_fetch; git_remote_branch_exists develop && echo develop; git_remote_branches "release/*"'

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf 'develop\nrelease/2.0.0')" ]
  [ -z "$stderr" ]
}
