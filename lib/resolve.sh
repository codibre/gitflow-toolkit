# shellcheck shell=bash
# Current and next version from every source of truth: the version file on a
# base ref, version tags and remote release/hotfix branches. Only local refs
# are read; callers load the config and fetch beforehand.

resolve_tag_prefix() {
  printf '%s' "${GF_TAG_PREFIX-v}"
}

resolve_tag_exists() {
  git show-ref --verify --quiet "refs/tags/$(resolve_tag_prefix)$1"
}

# Reads the version file through a temp copy that keeps the file's basename,
# since adapters may rely on it. Failures run in subshells so the copy is
# removed before exiting. Expects adapter_detect to have run.
resolve_file_version() {
  local ref="$1" tmpdir dest version status=0

  tmpdir="$(mktemp -d "${TMPDIR:-/tmp}/gitflow-resolve.XXXXXX")" || die "cannot create a temporary directory"
  dest="$tmpdir/${GF_ADAPTER_FILE##*/}"

  (git_show_file "$ref" "$GF_ADAPTER_FILE" "$dest") || status=$?
  if [ "$status" -eq 0 ]; then
    version="$(adapter_get "$dest")" || status=$?
  fi
  rm -rf "$tmpdir"
  [ "$status" -eq 0 ] || exit 1
  printf '%s\n' "$version"
}

# Prints "<version> <source>" for every valid version found in tags and in
# the remote branches of the given kinds (release and/or hotfix).
resolve_ref_versions() {
  local prefix name kind
  prefix="$(resolve_tag_prefix)"

  while IFS= read -r name; do
    [ -n "$name" ] || continue
    if semver_valid "${name#"$prefix"}"; then
      printf '%s tag %s\n' "${name#"$prefix"}" "$name"
    fi
  done <<EOF
$(git_tags "$prefix")
EOF

  for kind in "$@"; do
    while IFS= read -r name; do
      [ -n "$name" ] || continue
      if semver_valid "${name#"$kind"/}"; then
        printf '%s remote branch %s\n' "${name#"$kind"/}" "$name"
      fi
    done <<EOF
$(git_remote_branches "$kind/*")
EOF
  done
}

# resolve_current <base-ref> [branch kinds...]: kinds default to "release
# hotfix". A hotfix patches what is released, so it passes only "hotfix" and
# open release branches do not push it to the next minor.
resolve_current() {
  local ref="${1-}" file_version max source='' version origin
  [ -n "$ref" ] || usage_error "resolve_current requires a base ref"
  shift
  [ "$#" -gt 0 ] || set -- release hotfix

  adapter_detect
  file_version="$(resolve_file_version "$ref")"
  max="$file_version"

  while IFS=' ' read -r version origin; do
    [ -n "$version" ] || continue
    if [ "$(semver_cmp "$version" "$max")" = "1" ]; then
      max="$version"
      source="$origin"
    fi
  done <<EOF
$(resolve_ref_versions "$@")
EOF

  if [ -n "$source" ]; then
    warn "version file $GF_ADAPTER_FILE on $ref is $file_version, behind $max from $source"
  fi
  printf '%s\n' "$max"
}

resolve_next() {
  local kind="${1-}" ref="${2-}" explicit="${3-}" current next

  case "$kind" in
    major | minor | patch) ;;
    *) usage_error "unknown version kind '$kind' (expected major, minor or patch)" ;;
  esac
  [ -n "$ref" ] || usage_error "resolve_next requires a base ref"
  if [ "$kind" = patch ] && [ -n "$explicit" ]; then
    usage_error "an explicit version is not accepted for patch"
  fi
  [ -z "$explicit" ] || semver_require "$explicit"

  if [ "$kind" = patch ]; then
    current="$(resolve_current "$ref" hotfix)"
    next="$(semver_bump patch "$current")"
    while resolve_tag_exists "$next" || git_remote_branch_exists "hotfix/$next"; do
      next="$(semver_bump patch "$next")"
    done
    printf '%s\n' "$next"
    return 0
  fi

  current="$(resolve_current "$ref")"
  if [ -n "$explicit" ]; then
    if [ "$(semver_cmp "$explicit" "$current")" != "1" ]; then
      die "version $explicit must be greater than the current version $current"
    fi
    next="$explicit"
  else
    next="$(semver_bump "$kind" "$current")"
  fi

  if resolve_tag_exists "$next"; then
    die "tag $(resolve_tag_prefix)$next already exists"
  fi
  printf '%s\n' "$next"
}
