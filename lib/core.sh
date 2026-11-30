# shellcheck shell=bash
# Shared primitives: messages and exit-code conventions.
#   0 success, 1 failed precondition or operation, 2 usage error.

die() {
  printf 'gitflow: error: %s\n' "$*" >&2
  exit 1
}

usage_error() {
  printf 'gitflow: error: %s\n' "$*" >&2
  exit 2
}

warn() {
  printf 'gitflow: warning: %s\n' "$*" >&2
}

info() {
  printf '%s\n' "$*"
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "'$1' is required: $2"
}
