#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  INSTALL_HOME="${BATS_TEST_TMPDIR}/home/gitflow-toolkit"
  INSTALL_BIN="${BATS_TEST_TMPDIR}/home/bin"
  export GITFLOW_HOME="$INSTALL_HOME" GITFLOW_BIN_DIR="$INSTALL_BIN"
}

# A local toolkit repository with one commit and tag per given version.
create_toolkit_repo() {
  TOOLKIT_REPO="${BATS_TEST_TMPDIR}/toolkit.git"
  local work="${BATS_TEST_TMPDIR}/toolkit-work" version
  git init --quiet --bare "$TOOLKIT_REPO"
  git init --quiet "$work"
  cp -R "${GITFLOW_ROOT}/bin" "${GITFLOW_ROOT}/lib" "${GITFLOW_ROOT}/adapters" \
    "${GITFLOW_ROOT}/install.sh" "$work/"
  for version in "$@"; do
    printf '%s\n' "$version" >"$work/VERSION"
    git -C "$work" add -A
    git -C "$work" commit --quiet -m "chore(release): bump version to ${version}"
    git -C "$work" tag "v${version}"
  done
  if [ "$#" -gt 0 ]; then
    git -C "$work" push --quiet --tags "$TOOLKIT_REPO" HEAD:main
  fi
  export GITFLOW_REPO="file://${TOOLKIT_REPO}"
}

run_installer() {
  run --separate-stderr "${GITFLOW_TEST_BASH:-bash}" "${GITFLOW_ROOT}/install.sh" "$@"
}

@test "install.sh installs the highest release tag and links the command" {
  create_toolkit_repo 0.2.0 0.10.0 0.9.0

  run_installer

  [ "$status" -eq 0 ]
  [ -L "${INSTALL_BIN}/gitflow" ]
  run --separate-stderr "${INSTALL_BIN}/gitflow" --version
  [ "$output" = "0.10.0" ]
}

@test "install.sh ignores package tags when picking the latest release" {
  create_toolkit_repo 0.2.0 0.3.0
  git -C "${BATS_TEST_TMPDIR}/toolkit-work" tag vscode-v9.9.9
  git -C "${BATS_TEST_TMPDIR}/toolkit-work" tag mcp-v9.9.9
  git -C "${BATS_TEST_TMPDIR}/toolkit-work" push --quiet --tags "$TOOLKIT_REPO"

  run_installer

  [ "$status" -eq 0 ]
  run --separate-stderr "${INSTALL_BIN}/gitflow" --version
  [ "$output" = "0.3.0" ]
}

@test "install.sh installs the version given in GITFLOW_VERSION" {
  create_toolkit_repo 0.1.0 0.2.0

  GITFLOW_VERSION=v0.1.0 run_installer

  [ "$status" -eq 0 ]
  run --separate-stderr "${INSTALL_BIN}/gitflow" --version
  [ "$output" = "0.1.0" ]
}

@test "install.sh run again updates an existing installation" {
  create_toolkit_repo 0.1.0 0.2.0
  GITFLOW_VERSION=v0.1.0 run_installer
  [ "$status" -eq 0 ]

  run_installer

  [ "$status" -eq 0 ]
  run --separate-stderr "${INSTALL_BIN}/gitflow" --version
  [ "$output" = "0.2.0" ]
}

@test "install.sh warns when the bin directory is not on PATH" {
  create_toolkit_repo 0.1.0

  run_installer

  [ "$status" -eq 0 ]
  [[ "$stderr" == *"${INSTALL_BIN} is not on your PATH"* ]]
}

@test "install.sh does not warn when the bin directory is on PATH" {
  create_toolkit_repo 0.1.0

  PATH="${INSTALL_BIN}:${PATH}" run_installer

  [ "$status" -eq 0 ]
  [[ "$stderr" != *"not on your PATH"* ]]
}

@test "install.sh refuses to replace a directory that is not a toolkit installation" {
  create_toolkit_repo 0.1.0
  mkdir -p "$INSTALL_HOME"
  printf 'keep\n' >"${INSTALL_HOME}/notes.txt"

  run_installer

  [ "$status" -eq 1 ]
  [[ "$stderr" == *"${INSTALL_HOME} exists and is not a gitflow-toolkit installation"* ]]
  [ -f "${INSTALL_HOME}/notes.txt" ]
}

@test "install.sh refuses to replace a gitflow command it did not create" {
  create_toolkit_repo 0.1.0
  mkdir -p "$INSTALL_BIN"
  printf '#!/bin/sh\n' >"${INSTALL_BIN}/gitflow"

  run_installer

  [ "$status" -eq 1 ]
  [[ "$stderr" == *"${INSTALL_BIN}/gitflow already exists"* ]]
}

@test "install.sh fails when the repository has no release tag" {
  create_toolkit_repo
  git -C "${BATS_TEST_TMPDIR}/toolkit-work" commit --quiet --allow-empty -m "chore: initial"
  git -C "${BATS_TEST_TMPDIR}/toolkit-work" push --quiet "$TOOLKIT_REPO" HEAD:main

  run_installer

  [ "$status" -eq 1 ]
  [[ "$stderr" == *"no release tag found"* ]]
  [ ! -e "$INSTALL_HOME" ]
}

@test "install.sh --uninstall removes the command and the installation" {
  create_toolkit_repo 0.1.0
  run_installer
  [ "$status" -eq 0 ]

  run_installer --uninstall

  [ "$status" -eq 0 ]
  [ ! -e "${INSTALL_BIN}/gitflow" ]
  [ ! -L "${INSTALL_BIN}/gitflow" ]
  [ ! -e "$INSTALL_HOME" ]
}

@test "install.sh rejects unknown options with exit 2" {
  run_installer --frobnicate

  [ "$status" -eq 2 ]
  [[ "$stderr" == *"unknown option '--frobnicate'"* ]]
}

@test "make install puts gitflow under PREFIX and make uninstall removes it" {
  local prefix="${BATS_TEST_TMPDIR}/prefix"

  run make -C "$GITFLOW_ROOT" install PREFIX="$prefix"
  [ "$status" -eq 0 ]
  run --separate-stderr "${prefix}/bin/gitflow" --version
  [ "$status" -eq 0 ]
  [ "$output" = "$(cat "${GITFLOW_ROOT}/VERSION")" ]

  run make -C "$GITFLOW_ROOT" uninstall PREFIX="$prefix"
  [ "$status" -eq 0 ]
  [ ! -e "${prefix}/bin/gitflow" ]
  [ ! -L "${prefix}/bin/gitflow" ]
  [ ! -e "${prefix}/share/gitflow-toolkit" ]
}

@test "make install honors DESTDIR for staged installs" {
  local stage="${BATS_TEST_TMPDIR}/stage"

  run make -C "$GITFLOW_ROOT" install PREFIX=/opt/gf DESTDIR="$stage"

  [ "$status" -eq 0 ]
  [ -x "${stage}/opt/gf/share/gitflow-toolkit/bin/gitflow" ]
  [ "$(readlink "${stage}/opt/gf/bin/gitflow")" = "/opt/gf/share/gitflow-toolkit/bin/gitflow" ]
}

@test "make install copies only the CLI files, not the npm workspace" {
  local stage="${BATS_TEST_TMPDIR}/stage"

  run make -C "$GITFLOW_ROOT" install PREFIX=/opt/gf DESTDIR="$stage"

  [ "$status" -eq 0 ]
  run env LC_ALL=C ls -A "${stage}/opt/gf/share/gitflow-toolkit"
  [ "$output" = "$(printf '%s\n' LICENSE VERSION adapters bin lib)" ]
}
