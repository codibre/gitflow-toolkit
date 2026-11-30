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
