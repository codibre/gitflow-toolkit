# shellcheck shell=bash
# Shared primitives: messages and exit-code conventions.
#   0 success, 1 failed precondition or operation, 2 usage error.

# In JSON mode (lib/json.sh) errors and warnings are also recorded for the
# document; what is printed stays the same.
die() {
  printf 'gitflow: error: %s\n' "$*" >&2
  [ -z "${GF_JSON_DIR-}" ] || json_record_error "$*"
  exit 1
}

usage_error() {
  printf 'gitflow: error: %s\n' "$*" >&2
  [ -z "${GF_JSON_DIR-}" ] || json_record_error "$*"
  exit 2
}

warn() {
  printf 'gitflow: warning: %s\n' "$*" >&2
  [ -z "${GF_JSON_DIR-}" ] || json_record_warning "$*"
}

info() {
  printf '%s\n' "$*"
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "'$1' is required: $2"
}
