# shellcheck shell=bash
# Shared setup for every bats file: isolated git config, CLI runner and
# a scenario builder with a bare remote and a clone tracking it.

bats_require_minimum_version 1.5.0

GITFLOW_ROOT="$(cd "$(dirname "${BATS_TEST_FILENAME}")/.." && pwd)"
export GITFLOW_ROOT

common_setup() {
  export GIT_CONFIG_NOSYSTEM=1
  export GIT_CONFIG_GLOBAL="${BATS_TEST_TMPDIR}/gitconfig"
  git config --global user.name "gitflow-toolkit tests"
  git config --global user.email "tests@example.invalid"
  git config --global init.defaultBranch main
  git config --global advice.detachedHead false
}

gitflow() {
  "${GITFLOW_TEST_BASH:-bash}" "${GITFLOW_ROOT}/bin/gitflow" "$@"
}

create_scenario() {
  SCENARIO_REMOTE="${BATS_TEST_TMPDIR}/remote.git"
  SCENARIO_WORK="${BATS_TEST_TMPDIR}/work"

  git init --quiet --bare "${SCENARIO_REMOTE}"
  git init --quiet "${SCENARIO_WORK}"
  cd "${SCENARIO_WORK}" || return 1
  git remote add origin "${SCENARIO_REMOTE}"
  printf '# scenario\n' >README.md
  git add README.md
  git commit --quiet -m "chore: initial commit"
  git push --quiet -u origin main
  git branch --quiet develop
  git push --quiet origin develop

  export SCENARIO_REMOTE SCENARIO_WORK
}

# json_value <json> <path>: prints the value at a dot-separated path (array
# indices as numbers) re-encoded as compact JSON, so tests compare it with a
# literal such as '"release/1.5.0"', 'true' or 'null'. Fails if <json> is not
# exactly one JSON object or the path does not exist.
json_value() {
  json_query json "$@"
}

# json_text <json> <path>: prints the string at <path> decoded, as plain text.
json_text() {
  json_query text "$@"
}

json_query() {
  python3 -I -c '
import json, sys
doc = json.loads(sys.argv[2])
if not isinstance(doc, dict):
    sys.exit("not a JSON object")
value = doc
for key in [k for k in sys.argv[3].split(".") if k]:
    value = value[int(key)] if isinstance(value, list) else value[key]
if sys.argv[1] == "text":
    if not isinstance(value, str):
        sys.exit("not a string")
    print(value)
else:
    print(json.dumps(value, ensure_ascii=False, separators=(",", ":")))
' "$1" "$2" "${3-}"
}

# create_container [--git-file]: a bare remote with main and develop, and a
# worktree container cloned from it: the bare repository in .bare (with
# --git-file: in repo.git, with a .git file pointing to it), the fetch
# refspec a bare clone omits, and a develop worktree. CONTAINER_DIR is a
# physical path, as git prints it (macOS: /var is a symlink).
create_container() {
  local bare_name=.bare seed="${BATS_TEST_TMPDIR}/seed"
  [ "${1-}" != --git-file ] || bare_name=repo.git

  CONTAINER_REMOTE="${BATS_TEST_TMPDIR}/container-remote.git"
  git init --quiet --bare "${CONTAINER_REMOTE}"
  git init --quiet "$seed"
  (
    cd "$seed" || exit 1
    git remote add origin "${CONTAINER_REMOTE}"
    printf '# container\n' >README.md
    git add README.md
    git commit --quiet -m "chore: initial commit"
    git push --quiet origin main
    git push --quiet origin main:refs/heads/develop
  )
  rm -rf "$seed"

  mkdir -p "${BATS_TEST_TMPDIR}/container"
  CONTAINER_DIR="$(cd -P "${BATS_TEST_TMPDIR}/container" && pwd)"
  CONTAINER_GIT_DIR="${CONTAINER_DIR}/${bare_name}"
  git clone --quiet --bare "${CONTAINER_REMOTE}" "${CONTAINER_GIT_DIR}"
  git --git-dir="${CONTAINER_GIT_DIR}" config remote.origin.fetch '+refs/heads/*:refs/remotes/origin/*'
  git --git-dir="${CONTAINER_GIT_DIR}" fetch --quiet origin
  [ "$bare_name" = .bare ] || printf 'gitdir: ./%s\n' "$bare_name" >"${CONTAINER_DIR}/.git"
  git --git-dir="${CONTAINER_GIT_DIR}" worktree add --quiet "${CONTAINER_DIR}/develop" develop
  cd "${CONTAINER_DIR}/develop" || return 1

  export CONTAINER_REMOTE CONTAINER_DIR CONTAINER_GIT_DIR
}
