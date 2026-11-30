# shellcheck shell=bash
# Pure helpers on plain X.Y.Z versions (no pre-release, no build metadata).

semver_valid() {
  # Leading zeros are rejected here so later arithmetic never sees octal.
  local pattern='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'
  [[ "${1-}" =~ $pattern ]]
}

semver_require() {
  set -- "${1-}"
  semver_valid "$1" || die "invalid version '$1' (expected X.Y.Z)"
}

semver_cmp() {
  semver_require "${1-}"
  semver_require "${2-}"

  local a_major a_minor a_patch b_major b_minor b_patch
  IFS=. read -r a_major a_minor a_patch <<<"$1"
  IFS=. read -r b_major b_minor b_patch <<<"$2"

  local a b pair
  for pair in "$a_major $b_major" "$a_minor $b_minor" "$a_patch $b_patch"; do
    a=${pair% *}
    b=${pair#* }
    if ((a > b)); then
      printf '1\n'
      return 0
    fi
    if ((a < b)); then
      printf -- '-1\n'
      return 0
    fi
  done
  printf '0\n'
}

semver_max() {
  [ "$#" -gt 0 ] || usage_error "semver_max requires at least one version"

  local version
  for version in "$@"; do
    semver_require "$version"
  done

  local max=$1
  for version in "$@"; do
    if [ "$(semver_cmp "$version" "$max")" = "1" ]; then
      max=$version
    fi
  done
  printf '%s\n' "$max"
}

semver_bump() {
  local kind=${1-} version=${2-}
  case "$kind" in
    major | minor | patch) ;;
    *) usage_error "unknown bump kind '$kind' (expected major, minor or patch)" ;;
  esac
  semver_require "$version"

  local major minor patch
  IFS=. read -r major minor patch <<<"$version"
  case "$kind" in
    major) printf '%d.0.0\n' "$((major + 1))" ;;
    minor) printf '%d.%d.0\n' "$major" "$((minor + 1))" ;;
    patch) printf '%d.%d.%d\n' "$major" "$minor" "$((patch + 1))" ;;
  esac
}
