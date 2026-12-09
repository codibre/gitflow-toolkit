# shellcheck shell=bash
# shellcheck disable=SC2034  # GF_ADAPTER* globals are read by the sourcing caller
# Chooses the version adapter and its file (relative to the repo root) and
# dispatches get/set to the executables in adapters/.

# With GF_ADAPTER_REF set, files are looked up in that commit instead of the
# working tree: gitflow worktree resolves the version of a branch before its
# worktree exists, possibly from a directory that is not a work tree.
adapter_detect() {
  local adapter="${GF_VERSION_ADAPTER:-auto}" file="${GF_VERSION_FILE:-}" root=''

  if [ -z "${GF_ADAPTER_REF-}" ]; then
    root="$(git rev-parse --show-toplevel 2>/dev/null)" || die "not inside a git work tree"
  fi

  if [ "$adapter" = auto ]; then
    if [ -n "$file" ]; then
      adapter="$(adapter_for_file "$file")"
    else
      adapter_scan_root "$root"
      adapter="$GF_ADAPTER"
      file="$GF_ADAPTER_FILE"
    fi
  elif [ -z "$file" ]; then
    file="$(adapter_default_file "$adapter")"
  fi

  if ! adapter_has_file "$root" "$file"; then
    [ -z "${GF_ADAPTER_REF-}" ] || die "version file not found on '${GF_ADAPTER_REF}': $file"
    die "version file not found in the working tree: $file"
  fi

  GF_ADAPTER="$adapter"
  GF_ADAPTER_FILE="$file"
}

adapter_default_file() {
  case "$1" in
    node) printf 'package.json' ;;
    python) printf 'pyproject.toml' ;;
    text) printf 'VERSION' ;;
    *) die "unknown version adapter '$1': expected auto, node, python or text" ;;
  esac
}

adapter_for_file() {
  case "${1##*/}" in
    package.json) printf 'node' ;;
    pyproject.toml) printf 'python' ;;
    *) printf 'text' ;;
  esac
}

adapter_scan_root() {
  local root="$1" adapter candidate found='' count=0

  for adapter in node python text; do
    candidate="$(adapter_default_file "$adapter")"
    if adapter_has_file "$root" "$candidate"; then
      count=$((count + 1))
      found="${found:+$found, }$candidate"
      GF_ADAPTER="$adapter"
      GF_ADAPTER_FILE="$candidate"
    fi
  done

  if [ "$count" -gt 1 ]; then
    die "several version files found at the repo root ($found); set version_adapter in .gitflow-toolkit"
  fi
  if [ "$count" -eq 0 ]; then
    die "no version file found at the repo root (supported: package.json, pyproject.toml, VERSION); set version_adapter or version_file in .gitflow-toolkit"
  fi
}

# adapter_has_file <root> <path>: in the working tree root, or in
# GF_ADAPTER_REF when it is set.
adapter_has_file() {
  if [ -n "${GF_ADAPTER_REF-}" ]; then
    [ "$(git cat-file -t "${GF_ADAPTER_REF}:$2" 2>/dev/null)" = blob ]
  else
    [ -f "$1/$2" ]
  fi
}

adapter_get() {
  adapter_run get "$1"
}

adapter_set() {
  adapter_run set "$1" "$2"
}

# Runs the adapter from the repo root so root-relative paths resolve and are
# echoed back unchanged. Output is held until success so a failing adapter
# never leaks partial results.
adapter_run() {
  local file="$2" root errfile out status=0

  if ! root="$(git rev-parse --show-toplevel 2>/dev/null)"; then
    # Reading a file by absolute path (resolve_file_version) needs no work
    # tree when the adapter is detected on a ref.
    [ -n "${GF_ADAPTER_REF-}" ] || die "not inside a git work tree"
    root="$PWD"
  fi
  errfile="$(mktemp "${TMPDIR:-/tmp}/gitflow-adapter.XXXXXX")" || die "cannot create a temporary file"

  out="$(cd "$root" && "$GITFLOW_ROOT/adapters/$GF_ADAPTER" "$@" 2>"$errfile")" || status=$?

  if [ -s "$errfile" ]; then
    cat "$errfile" >&2
    [ "$status" -eq 0 ] || [ -z "${GF_JSON_DIR-}" ] || adapter_record_error "$errfile"
  elif [ "$status" -ne 0 ]; then
    rm -f "$errfile"
    die "$GF_ADAPTER version adapter failed on '$file'"
  fi
  rm -f "$errfile"
  [ "$status" -eq 0 ] || exit 1
  [ -z "$out" ] || printf '%s\n' "$out"
}

# JSON mode: adapters print their own errors, so the last one is recorded
# as the run's error.
adapter_record_error() {
  local line message=''
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in
      'gitflow: error: '*) message="${line#gitflow: error: }" ;;
    esac
  done <"$1"
  [ -z "$message" ] || json_record_error "$message"
}
