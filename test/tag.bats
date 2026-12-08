#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
}

write_version_file() {
  local kind="$1" version="$2"
  case "$kind" in
    node) printf '{\n  "name": "sample",\n  "version": "%s"\n}\n' "$version" >package.json ;;
    python) printf '[project]\nname = "sample"\nversion = "%s"\n' "$version" >pyproject.toml ;;
    text) printf '%s\n' "$version" >VERSION ;;
  esac
}

version_file_name() {
  case "$1" in
    node) printf 'package.json' ;;
    python) printf 'pyproject.toml' ;;
    text) printf 'VERSION' ;;
  esac
}

# Scenario whose main (local and remote) has a committed version file.
create_release_scenario() {
  local kind="$1" version="$2"
  create_scenario
  write_version_file "$kind" "$version"
  git add "$(version_file_name "$kind")"
  git commit --quiet -m "chore(release): ${version}"
  git push --quiet origin main
}

remote_tag_commit() {
  git ls-remote --tags origin "refs/tags/$1^{}" | cut -f1
}

@test "tag creates an annotated tag on HEAD and pushes it (node)" {
  create_release_scenario node 1.5.0
  local short
  short="$(git rev-parse --short HEAD)"

  run --separate-stderr gitflow tag

  [ "$status" -eq 0 ]
  [ "$output" = "Tagged ${short} as 'v1.5.0' and pushed it to 'origin'." ]
  [ -z "$stderr" ]
  [ "$(git cat-file -t v1.5.0)" = "tag" ]
  [ "$(git rev-parse 'v1.5.0^{commit}')" = "$(git rev-parse HEAD)" ]
  [ "$(git for-each-ref --format='%(contents:subject)' refs/tags/v1.5.0)" = "Release 1.5.0" ]
  [ "$(remote_tag_commit v1.5.0)" = "$(git rev-parse HEAD)" ]
}

@test "second run is a no-op that exits 0 (python)" {
  create_release_scenario python 1.5.0
  run --separate-stderr gitflow tag
  [ "$status" -eq 0 ]
  local tag_object
  tag_object="$(git rev-parse v1.5.0)"

  run --separate-stderr gitflow tag

  [ "$status" -eq 0 ]
  [ "$output" = "Tag 'v1.5.0' already points to HEAD; nothing to do." ]
  [ -z "$stderr" ]
  [ "$(git rev-parse v1.5.0)" = "$tag_object" ]
  [ "$(git ls-remote --tags origin refs/tags/v1.5.0 | cut -f1)" = "$tag_object" ]
}

@test "existing local tag on HEAD missing on the remote is pushed (text)" {
  create_release_scenario text 1.5.0
  git tag -a v1.5.0 -m "Release 1.5.0"

  run --separate-stderr gitflow tag

  [ "$status" -eq 0 ]
  [ "$output" = "Tag 'v1.5.0' already points to HEAD; nothing to do." ]
  [ -z "$stderr" ]
  [ "$(remote_tag_commit v1.5.0)" = "$(git rev-parse HEAD)" ]
}

@test "tag existing on a different commit exits 1" {
  create_release_scenario text 1.5.0
  git tag -a v1.5.0 -m "Release 1.5.0" HEAD~1
  git push --quiet origin refs/tags/v1.5.0

  run --separate-stderr gitflow tag

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: tag 'v1.5.0' already exists on a different commit" ]
  [ "$(git rev-parse 'v1.5.0^{commit}')" = "$(git rev-parse HEAD~1)" ]
}

@test "tag existing only on the remote on a different commit exits 1" {
  create_release_scenario node 1.5.0
  git tag -a v1.5.0 -m "Release 1.5.0" HEAD~1
  git push --quiet origin refs/tags/v1.5.0
  git tag -d v1.5.0 >/dev/null

  run --separate-stderr gitflow tag

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: tag 'v1.5.0' already exists on a different commit" ]
}

@test "not on the main branch exits 1 and creates no tag" {
  create_release_scenario text 1.5.0
  git switch --quiet develop

  run --separate-stderr gitflow tag

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: 'tag' must run on 'main' (current: 'develop')" ]
  [ -z "$(git tag -l)" ]
  [ -z "$(git ls-remote --tags origin)" ]
}

@test "main_branch from config decides where tag may run" {
  create_release_scenario text 1.5.0
  printf 'main_branch=master\n' >.gitflow-toolkit

  run --separate-stderr gitflow tag

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: 'tag' must run on 'master' (current: 'main')" ]
  [ -z "$(git tag -l)" ]
}

@test "custom tag_prefix is used for the tag name" {
  create_release_scenario python 2.0.1
  printf 'tag_prefix=release-\n' >.gitflow-toolkit
  git add .gitflow-toolkit
  git commit --quiet -m "chore: configure gitflow"
  local short
  short="$(git rev-parse --short HEAD)"

  run --separate-stderr gitflow tag

  [ "$status" -eq 0 ]
  [ "$output" = "Tagged ${short} as 'release-2.0.1' and pushed it to 'origin'." ]
  [ -z "$stderr" ]
  [ "$(remote_tag_commit release-2.0.1)" = "$(git rev-parse HEAD)" ]
  [ "$(git tag -l)" = "release-2.0.1" ]
}

@test "empty tag_prefix tags with the bare version" {
  create_release_scenario node 3.4.5
  printf 'tag_prefix=\n' >.gitflow-toolkit
  git add .gitflow-toolkit
  git commit --quiet -m "chore: configure gitflow"

  run --separate-stderr gitflow tag

  [ "$status" -eq 0 ]
  [ "$output" = "Tagged $(git rev-parse --short HEAD) as '3.4.5' and pushed it to 'origin'." ]
  [ "$(remote_tag_commit 3.4.5)" = "$(git rev-parse HEAD)" ]
  [ "$(git tag -l)" = "3.4.5" ]
}

@test "uncommitted change to the version file is ignored" {
  create_release_scenario text 1.5.0
  write_version_file text 9.9.9

  run --separate-stderr gitflow tag

  [ "$status" -eq 0 ]
  [ "$output" = "Tagged $(git rev-parse --short HEAD) as 'v1.5.0' and pushed it to 'origin'." ]
  [ "$(git tag -l)" = "v1.5.0" ]
  [ "$(cat VERSION)" = "9.9.9" ]
}

@test "push failure exits 1" {
  create_release_scenario text 1.5.0
  cat >"${SCENARIO_REMOTE}/hooks/pre-receive" <<'EOF'
#!/bin/sh
echo "rejected by test hook" >&2
exit 1
EOF
  chmod +x "${SCENARIO_REMOTE}/hooks/pre-receive"

  run --separate-stderr gitflow tag

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [[ "$stderr" == *"gitflow: error: could not push tag 'v1.5.0' to 'origin'" ]]
  [ -z "$(git ls-remote --tags origin)" ]
}

@test "extra argument exits 2" {
  create_release_scenario text 1.5.0

  run --separate-stderr gitflow tag v1.5.0

  [ "$status" -eq 2 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: usage: gitflow tag" ]
  [ -z "$(git tag -l)" ]
}

@test "tag --json reports the created and pushed tag" {
  create_release_scenario text 1.5.0

  run --separate-stderr gitflow tag --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" command)" = '"tag"' ]
  [ "$(json_value "$output" result)" = "{\"tag\":\"v1.5.0\",\"version\":\"1.5.0\",\"commit\":\"$(git rev-parse HEAD)\",\"created\":true,\"pushed\":true}" ]
  [ "$stderr" = "Tagged $(git rev-parse --short HEAD) as 'v1.5.0' and pushed it to 'origin'." ]
}

@test "tag --json on an already tagged HEAD reports nothing created nor pushed" {
  create_release_scenario text 1.5.0
  run --separate-stderr gitflow tag

  run --separate-stderr gitflow tag --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.created)" = false ]
  [ "$(json_value "$output" result.pushed)" = false ]
  [ "$(json_value "$output" result.tag)" = '"v1.5.0"' ]
}

@test "tag --json pushes an existing local tag missing on the remote" {
  create_release_scenario text 1.5.0
  git tag -a v1.5.0 -m "Release 1.5.0"

  run --separate-stderr gitflow tag --json

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result.created)" = false ]
  [ "$(json_value "$output" result.pushed)" = true ]
}

@test "tag --json on a tag of another commit reports the error" {
  create_release_scenario text 1.5.0
  git tag -a v1.5.0 -m "Release 1.5.0" HEAD~1
  git push --quiet origin refs/tags/v1.5.0

  run --separate-stderr gitflow tag --json

  [ "$status" -eq 1 ]
  [ "$(json_value "$output" ok)" = false ]
  [ "$(json_value "$output" result.tag)" = '"v1.5.0"' ]
  [ "$(json_value "$output" error.message)" = "\"tag 'v1.5.0' already exists on a different commit\"" ]
}

@test "a version file missing at HEAD exits 1 and leaves no temporary files" {
  create_scenario
  printf '1.5.0\n' >VERSION
  export TMPDIR="${BATS_TEST_TMPDIR}/tmp"
  mkdir -p "$TMPDIR"

  run --separate-stderr gitflow tag

  [ "$status" -eq 1 ]
  [ "$stderr" = "gitflow: error: 'VERSION' not found on 'HEAD'" ]
  [ -z "$(ls -A "$TMPDIR")" ]
}
