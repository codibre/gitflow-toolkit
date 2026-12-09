# shellcheck shell=bash
# shellcheck disable=SC2034  # GF_* globals are read by the sourcing caller
# Loads .gitflow-toolkit into GF_* globals. The file is parsed as key=value
# data and is never sourced or evaluated.

config_load() {
  local file="${1:-}"
  local root

  config_defaults
  if [ -n "$file" ]; then
    [ -f "$file" ] || die "config file not found: $file"
  else
    root="$(git rev-parse --show-toplevel 2>/dev/null)" || return 0
    file="$root/.gitflow-toolkit"
    [ -f "$file" ] || return 0
  fi
  [ -r "$file" ] || die "config file not readable: $file"

  # The first argument only names the file in messages.
  # shellcheck disable=SC2094
  config_parse "$file" <"$file"
}

# config_load_ref <git dir>: loads .gitflow-toolkit from a branch instead of
# a working tree, for directories that are not work trees (the directory of
# a worktree container). The blob is read as data, never checked out. The
# remote develop branch wins over the local one; the defaults name both.
config_load_ref() {
  local git_dir="$1" ref label content

  config_defaults
  for ref in "refs/remotes/${GF_REMOTE}/${GF_DEVELOP_BRANCH}" "refs/heads/${GF_DEVELOP_BRANCH}"; do
    git --git-dir="$git_dir" rev-parse --verify --quiet "${ref}^{commit}" >/dev/null || continue
    case "$ref" in
      refs/remotes/*) label="${ref#refs/remotes/}" ;;
      *) label="${ref#refs/heads/}" ;;
    esac
    git --git-dir="$git_dir" cat-file -e "${ref}:.gitflow-toolkit" 2>/dev/null || return 0
    content="$(git --git-dir="$git_dir" cat-file blob "${ref}:.gitflow-toolkit")" ||
      die "cannot read .gitflow-toolkit from '${label}'"
    config_parse "${label}:.gitflow-toolkit" <<EOF_CONFIG
$content
EOF_CONFIG
    return 0
  done
  warn "no develop branch found to read .gitflow-toolkit from; using the defaults"
}

config_defaults() {
  GF_MAIN_BRANCH=main
  GF_DEVELOP_BRANCH=develop
  GF_REMOTE=origin
  GF_TAG_PREFIX=v
  GF_VERSION_ADAPTER=auto
  GF_VERSION_FILE=
  GF_WORKTREE_ROOT=
  GF_WORKTREE_PATH='{type}/{name}'
  GF_WORKTREE_SUBMODULES=auto
  GF_WORKTREE_POST_CREATE=
}

# config_parse <label>: parses key=value lines from stdin; <label> names the
# source in error messages.
config_parse() {
  local file="$1"
  local line key value lineno=0
  while IFS= read -r line || [ -n "$line" ]; do
    lineno=$((lineno + 1))
    line="${line%$'\r'}"
    line="$(config_trim "$line")"
    case "$line" in
      '' | '#'*) continue ;;
    esac

    case "$line" in
      *=*) ;;
      *) die "$file:$lineno: malformed line, expected key=value" ;;
    esac
    key="$(config_trim "${line%%=*}")"
    value="$(config_trim "${line#*=}")"
    [ -n "$key" ] || die "$file:$lineno: malformed line, expected key=value"

    # A comment needs whitespace before '#', unless it starts the value.
    case "$value" in
      '#'*) value= ;;
      *) value="$(config_trim "${value%%[[:space:]]#*}")" ;;
    esac

    config_set "$file:$lineno" "$key" "$value"
  done

  if [ "$GF_MAIN_BRANCH" = "$GF_DEVELOP_BRANCH" ]; then
    die "$file: main_branch and develop_branch must differ (both '$GF_MAIN_BRANCH')"
  fi
}

config_trim() {
  local s="$1"
  s="${s#"${s%%[![:space:]]*}"}"
  s="${s%"${s##*[![:space:]]}"}"
  printf '%s' "$s"
}

config_set() {
  local where="$1" key="$2" value="$3"

  case "$key" in
    main_branch | develop_branch | remote | tag_prefix | version_adapter | version_file | worktree_root | worktree_path | worktree_submodules | worktree_post_create) ;;
    *) die "$where: unknown key '$key'" ;;
  esac
  if [ -z "$value" ] && [ "$key" != tag_prefix ]; then
    die "$where: empty value for '$key'"
  fi

  case "$key" in
    main_branch)
      config_valid_branch "$value" || die "$where: invalid $key '$value': not a valid branch name"
      GF_MAIN_BRANCH="$value"
      ;;
    develop_branch)
      config_valid_branch "$value" || die "$where: invalid $key '$value': not a valid branch name"
      GF_DEVELOP_BRANCH="$value"
      ;;
    remote)
      local remote_re='^[A-Za-z0-9._-]+$'
      [[ "$value" =~ $remote_re ]] || die "$where: invalid $key '$value': allowed characters are A-Z a-z 0-9 . _ -"
      GF_REMOTE="$value"
      ;;
    tag_prefix)
      local prefix_re='^[A-Za-z0-9._/-]*$'
      [[ "$value" =~ $prefix_re ]] || die "$where: invalid $key '$value': allowed characters are A-Z a-z 0-9 . _ / -"
      GF_TAG_PREFIX="$value"
      ;;
    version_adapter)
      case "$value" in
        auto | node | python | text) ;;
        *) die "$where: invalid $key '$value': expected auto, node, python or text" ;;
      esac
      GF_VERSION_ADAPTER="$value"
      ;;
    version_file)
      case "$value" in
        /* | .. | ../* | */.. | */../*) die "$where: invalid $key '$value': must be a relative path without '..'" ;;
      esac
      GF_VERSION_FILE="$value"
      ;;
    worktree_root)
      config_relative_path "$value" || die "$where: invalid $key '$value': must be a relative path without '..'"
      GF_WORKTREE_ROOT="$value"
      ;;
    worktree_path)
      config_relative_path "$value" || die "$where: invalid $key '$value': must be a relative path without '..'"
      config_check_template "$where" "$value"
      GF_WORKTREE_PATH="$value"
      ;;
    worktree_submodules)
      case "$value" in
        auto | always | never) ;;
        *) die "$where: invalid $key '$value': expected auto, always or never" ;;
      esac
      GF_WORKTREE_SUBMODULES="$value"
      ;;
    worktree_post_create)
      config_relative_path "$value" || die "$where: invalid $key '$value': must be a relative path without '..'"
      GF_WORKTREE_POST_CREATE="$value"
      ;;
  esac
}

config_relative_path() {
  case "$1" in
    /* | .. | ../* | */.. | */../*) return 1 ;;
  esac
}

# Only {type}, {name} and {branch} may appear, and {name} or {branch} must,
# so that two branches never share a directory.
config_check_template() {
  local where="$1" template="$2" rest="$2" placeholder
  while :; do
    case "$rest" in
      *'{'*) ;;
      *) break ;;
    esac
    rest="${rest#*'{'}"
    placeholder="{${rest%%'}'*}}"
    case "$rest" in
      *'}'*) ;;
      *) placeholder="{${rest}" ;;
    esac
    case "$placeholder" in
      '{type}' | '{name}' | '{branch}') ;;
      *) die "$where: invalid worktree_path '$template': unknown placeholder '$placeholder'; known: {type}, {name}, {branch}" ;;
    esac
    rest="${rest#*'}'}"
  done
  case "$template" in
    *'{name}'* | *'{branch}'*) ;;
    *) die "$where: invalid worktree_path '$template': must contain {name} or {branch}" ;;
  esac
}

# git expands shorthands such as @{-1} inside a repo; requiring the output to
# match the input rejects them.
config_valid_branch() {
  local normalized
  normalized="$(git check-ref-format --branch "$1" 2>/dev/null)" || return 1
  [ "$normalized" = "$1" ]
}
