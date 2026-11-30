#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
  create_scenario
}

run_adapter_lib() {
  local script="$1"
  shift
  run --separate-stderr "${GITFLOW_TEST_BASH:-bash}" -c \
    'set -euo pipefail; . "$GITFLOW_ROOT/lib/core.sh"; . "$GITFLOW_ROOT/lib/adapter.sh"; '"${script}" _ "$@"
}

# Runs adapter_detect with the given version_adapter and version_file values.
detect() {
  run_adapter_lib 'GF_VERSION_ADAPTER="$1"; GF_VERSION_FILE="$2"; adapter_detect; printf "%s %s\n" "$GF_ADAPTER" "$GF_ADAPTER_FILE"' "$@"
}

write_package_json() {
  mkdir -p "$(dirname "$1")"
  printf '{\n  "name": "app",\n  "version": "%s"\n}\n' "$2" >"$1"
}

write_pyproject() {
  mkdir -p "$(dirname "$1")"
  printf '[project]\nname = "app"\nversion = "%s"\n' "$2" >"$1"
}

# Builds a GITFLOW_ROOT copy whose given adapter is replaced by a script body.
fake_adapter_root() {
  local root="${BATS_TEST_TMPDIR}/fake-root"
  mkdir -p "${root}/adapters"
  cp -R "${GITFLOW_ROOT}/lib" "${root}/lib"
  printf '#!/usr/bin/env bash\n%s\n' "$2" >"${root}/adapters/$1"
  chmod +x "${root}/adapters/$1"
  printf '%s' "${root}"
}

@test "adapter_detect picks node when only package.json is at the root" {
  write_package_json package.json 1.2.3

  detect auto ''

  [ "$status" -eq 0 ]
  [ "$output" = "node package.json" ]
  [ -z "$stderr" ]
}

@test "adapter_detect picks python when only pyproject.toml is at the root" {
  write_pyproject pyproject.toml 1.2.3

  detect auto ''

  [ "$status" -eq 0 ]
  [ "$output" = "python pyproject.toml" ]
  [ -z "$stderr" ]
}

@test "adapter_detect picks text when only VERSION is at the root" {
  printf '1.2.3\n' >VERSION

  detect auto ''

  [ "$status" -eq 0 ]
  [ "$output" = "text VERSION" ]
  [ -z "$stderr" ]
}

@test "adapter_detect works from a subdirectory and returns a root-relative path" {
  printf '1.2.3\n' >VERSION
  mkdir -p deep/dir
  cd deep/dir

  detect auto ''

  [ "$status" -eq 0 ]
  [ "$output" = "text VERSION" ]
}

@test "adapter_detect fails listing the files when several are at the root" {
  write_package_json package.json 1.2.3
  printf '1.2.3\n' >VERSION

  detect auto ''

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: several version files found at the repo root (package.json, VERSION); set version_adapter in .gitflow-toolkit" ]
}

@test "adapter_detect fails listing the supported files when none is at the root" {
  detect auto ''

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: no version file found at the repo root (supported: package.json, pyproject.toml, VERSION); set version_adapter or version_file in .gitflow-toolkit" ]
}

@test "adapter_detect uses the default file of an explicit adapter despite other files" {
  write_package_json package.json 1.2.3
  write_pyproject pyproject.toml 1.2.3
  printf '1.2.3\n' >VERSION

  detect python ''

  [ "$status" -eq 0 ]
  [ "$output" = "python pyproject.toml" ]
}

@test "adapter_detect uses both an explicit adapter and an explicit file" {
  mkdir -p meta
  printf '1.2.3\n' >meta/release.txt

  detect text meta/release.txt

  [ "$status" -eq 0 ]
  [ "$output" = "text meta/release.txt" ]
}

@test "adapter_detect infers the adapter from the basename of version_file" {
  write_package_json packages/app/package.json 1.2.3
  write_pyproject svc/pyproject.toml 1.2.3
  mkdir -p meta
  printf '1.2.3\n' >meta/release.txt

  detect auto packages/app/package.json
  [ "$status" -eq 0 ]
  [ "$output" = "node packages/app/package.json" ]

  detect auto svc/pyproject.toml
  [ "$status" -eq 0 ]
  [ "$output" = "python svc/pyproject.toml" ]

  detect auto meta/release.txt
  [ "$status" -eq 0 ]
  [ "$output" = "text meta/release.txt" ]
}

@test "adapter_detect fails naming a configured version_file that does not exist" {
  detect auto packages/app/package.json

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: version file not found in the working tree: packages/app/package.json" ]
}

@test "adapter_detect fails naming the default file of an explicit adapter when missing" {
  write_package_json package.json 1.2.3

  detect text ''

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: version file not found in the working tree: VERSION" ]
}

@test "adapter_get and adapter_set handle a node package in a subfolder with its lock file" {
  write_package_json packages/app/package.json 1.2.3
  printf '{\n  "name": "app",\n  "version": "1.2.3",\n  "lockfileVersion": 3,\n  "packages": {\n    "": {\n      "name": "app",\n      "version": "1.2.3"\n    }\n  }\n}\n' >packages/app/package-lock.json
  mkdir -p elsewhere
  cd elsewhere

  run_adapter_lib 'GF_VERSION_ADAPTER=auto; GF_VERSION_FILE=packages/app/package.json; adapter_detect; adapter_get "$GF_ADAPTER_FILE"; adapter_set "$GF_ADAPTER_FILE" 1.3.0; adapter_get "$GF_ADAPTER_FILE"'

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '1.2.3\npackages/app/package.json\npackages/app/package-lock.json\n1.3.0')" ]
  [ -z "$stderr" ]
  grep -q '"version": "1.3.0"' ../packages/app/package.json
  [ "$(grep -c '"version": "1.3.0"' ../packages/app/package-lock.json)" -eq 2 ]
}

@test "adapter_get and adapter_set delegate to the python adapter" {
  write_pyproject pyproject.toml 0.4.1

  run_adapter_lib 'GF_ADAPTER=python; adapter_get pyproject.toml; adapter_set pyproject.toml 0.5.0'

  [ "$status" -eq 0 ]
  [ "$output" = "$(printf '0.4.1\npyproject.toml')" ]
  [ "$(cat pyproject.toml)" = "$(printf '[project]\nname = "app"\nversion = "0.5.0"')" ]
}

@test "adapter_get reads a file outside the repo given by absolute path" {
  printf '2.0.0\n' >VERSION
  git add VERSION
  git commit --quiet -m "chore: add version"
  printf '9.9.9\n' >VERSION
  local snapshot="${BATS_TEST_TMPDIR}/snapshot"
  git show HEAD:VERSION >"${snapshot}"

  run_adapter_lib 'GF_ADAPTER=text; adapter_get "$1"' "${snapshot}"

  [ "$status" -eq 0 ]
  [ "$output" = "2.0.0" ]
}

@test "adapter_get propagates the adapter error for invalid version content" {
  printf '1.2\n' >VERSION

  run_adapter_lib 'GF_ADAPTER=text; adapter_get VERSION; echo unreachable'

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: VERSION: expected a plain X.Y.Z version, found '1.2'" ]
}

@test "adapter_set propagates the adapter error and leaves the file untouched" {
  printf '1.2.3\n' >VERSION

  run_adapter_lib 'GF_ADAPTER=text; adapter_set VERSION 1.3; echo unreachable'

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: invalid version '1.3' (expected X.Y.Z)" ]
  [ "$(cat VERSION)" = "1.2.3" ]
}

@test "adapter_get reports a generic error when the adapter fails silently" {
  GITFLOW_ROOT="$(fake_adapter_root text 'exit 2')"
  printf '1.2.3\n' >VERSION

  run_adapter_lib 'GF_ADAPTER=text; adapter_get VERSION'

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: text version adapter failed on 'VERSION'" ]
}

@test "adapter_set discards partial output of a failing adapter" {
  GITFLOW_ROOT="$(fake_adapter_root text 'echo VERSION; echo "gitflow: error: boom" >&2; exit 1')"
  printf '1.2.3\n' >VERSION

  run_adapter_lib 'GF_ADAPTER=text; adapter_set VERSION 1.3.0'

  [ "$status" -eq 1 ]
  [ -z "$output" ]
  [ "$stderr" = "gitflow: error: boom" ]
}
