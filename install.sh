#!/usr/bin/env bash
# Installs, updates or removes gitflow-toolkit for the current user.
#
#   curl -fsSL https://raw.githubusercontent.com/codibre/gitflow-toolkit/main/install.sh | bash
#   curl -fsSL https://raw.githubusercontent.com/codibre/gitflow-toolkit/main/install.sh | bash -s -- --uninstall
#
# Environment:
#   GITFLOW_VERSION  tag (or branch) to install; default: the highest vX.Y.Z tag
#   GITFLOW_HOME     install directory; default: ~/.local/share/gitflow-toolkit
#   GITFLOW_BIN_DIR  directory that receives the gitflow link; default: ~/.local/bin
#   GITFLOW_REPO     repository to clone; default: the official GitHub repository
#
# This script is self-contained on purpose: it runs before the toolkit exists.
set -euo pipefail

DEFAULT_REPO='https://github.com/codibre/gitflow-toolkit.git'

die() {
  printf 'gitflow-install: error: %s\n' "$*" >&2
  exit 1
}

usage_error() {
  printf 'gitflow-install: error: %s\n' "$*" >&2
  exit 2
}

warn() {
  printf 'gitflow-install: warning: %s\n' "$*" >&2
}

usage() {
  cat <<'EOF'
usage: install.sh [--uninstall]

Installs gitflow-toolkit in GITFLOW_HOME (default ~/.local/share/gitflow-toolkit)
and links the gitflow command into GITFLOW_BIN_DIR (default ~/.local/bin).
Run it again to update. GITFLOW_VERSION selects a tag (default: the latest release).
EOF
}

# True when the directory holds a toolkit installation this script may replace.
is_installation() {
  [ -f "$1/bin/gitflow" ] && [ -f "$1/VERSION" ]
}

latest_tag() {
  git ls-remote --tags --refs "$1" 'v*' |
    sed -n 's|^[0-9a-f]*[[:space:]]*refs/tags/v\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)$|\1|p' |
    sort -t. -k1,1n -k2,2n -k3,3n |
    tail -n 1
}

# Fails unless the link path is free or already points to this installation.
check_link() {
  local link="$1" target="$2"
  if [ -L "$link" ]; then
    [ "$(readlink "$link")" = "$target" ] ||
      die "${link} already exists and points to $(readlink "$link"); remove it or set GITFLOW_BIN_DIR"
  elif [ -e "$link" ]; then
    die "${link} already exists; remove it or set GITFLOW_BIN_DIR"
  fi
}

install_toolkit() {
  local repo="$1" version="$2" home="$3" bin_dir="$4"
  local link="${bin_dir}/gitflow" target="${home}/bin/gitflow" staging

  command -v git >/dev/null 2>&1 || die "'git' is required"

  if [ -e "$home" ] && ! is_installation "$home"; then
    die "${home} exists and is not a gitflow-toolkit installation; remove it or set GITFLOW_HOME"
  fi
  check_link "$link" "$target"

  if [ -z "$version" ]; then
    version="$(latest_tag "$repo")" || die "cannot list tags of ${repo}"
    [ -n "$version" ] || die "no release tag found in ${repo}; set GITFLOW_VERSION"
    version="v${version}"
  fi

  mkdir -p "$(dirname "$home")" "$bin_dir"
  staging="${home}.installing.$$"
  rm -rf "$staging"
  # shellcheck disable=SC2064 # expand now: staging is local to this function
  trap "rm -rf '${staging}'" EXIT
  git -c advice.detachedHead=false clone --quiet --depth 1 --branch "$version" "$repo" "$staging" ||
    die "cannot clone ${repo} at ${version}"
  is_installation "$staging" || die "${repo} at ${version} is not a gitflow-toolkit repository"

  rm -rf "$home"
  mv "$staging" "$home"
  ln -sfn "$target" "$link"

  printf 'gitflow %s installed: %s -> %s\n' "$(cat "${home}/VERSION")" "$link" "$home"
  case ":${PATH}:" in
    *":${bin_dir}:"*) ;;
    *)
      warn "${bin_dir} is not on your PATH; add it to your shell profile (~/.bashrc, ~/.zshrc):"
      # shellcheck disable=SC2016 # $PATH is printed literally for the profile
      printf '  export PATH="%s:$PATH"\n' "$bin_dir" >&2
      ;;
  esac
}

uninstall_toolkit() {
  local home="$1" bin_dir="$2"
  local link="${bin_dir}/gitflow" target="${home}/bin/gitflow"

  if [ -L "$link" ] && [ "$(readlink "$link")" = "$target" ]; then
    rm -f "$link"
  fi
  if [ -e "$home" ]; then
    is_installation "$home" || die "${home} is not a gitflow-toolkit installation; not removing it"
    rm -rf "$home"
  fi
  printf 'gitflow-toolkit uninstalled\n'
}

main() {
  local action=install
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --uninstall) action=uninstall ;;
      -h | --help)
        usage
        return 0
        ;;
      *) usage_error "unknown option '$1'" ;;
    esac
    shift
  done

  local home="${GITFLOW_HOME:-${HOME}/.local/share/gitflow-toolkit}"
  local bin_dir="${GITFLOW_BIN_DIR:-${HOME}/.local/bin}"
  case "$action" in
    install) install_toolkit "${GITFLOW_REPO:-$DEFAULT_REPO}" "${GITFLOW_VERSION:-}" "$home" "$bin_dir" ;;
    uninstall) uninstall_toolkit "$home" "$bin_dir" ;;
  esac
}

main "$@"
