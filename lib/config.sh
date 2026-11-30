# shellcheck shell=bash
# shellcheck disable=SC2034  # GF_* globals are read by the sourcing caller
# Loads .gitflow-toolkit into GF_* globals. The file is parsed as key=value
# data and is never sourced or evaluated.

config_load() {
  local file="${1:-}"
  local root

  GF_MAIN_BRANCH=main
  GF_DEVELOP_BRANCH=develop
  GF_REMOTE=origin
  GF_TAG_PREFIX=v
  GF_VERSION_ADAPTER=auto
  GF_VERSION_FILE=

  if [ -n "$file" ]; then
    [ -f "$file" ] || die "config file not found: $file"
  else
    root="$(git rev-parse --show-toplevel 2>/dev/null)" || return 0
    file="$root/.gitflow-toolkit"
    [ -f "$file" ] || return 0
  fi
  [ -r "$file" ] || die "config file not readable: $file"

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
  done <"$file"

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
    main_branch | develop_branch | remote | tag_prefix | version_adapter | version_file) ;;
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
  esac
}

# git expands shorthands such as @{-1} inside a repo; requiring the output to
# match the input rejects them.
config_valid_branch() {
  local normalized
  normalized="$(git check-ref-format --branch "$1" 2>/dev/null)" || return 1
  [ "$normalized" = "$1" ]
}
