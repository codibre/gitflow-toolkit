# shellcheck shell=bash
# JSON output in pure bash: value encoders and the per-run result collector
# behind --json. Encoders print one JSON value without a trailing newline;
# composite encoders take values that are already encoded.
#
# The collector keeps its state in files under GF_JSON_DIR, not in
# variables, because die and warn often run inside $(...) subshells. Only
# the top-level shell prints the document, from its EXIT trap (subshells do
# not inherit it), on file descriptor 3: json_begin points stdout at stderr
# so nothing else can reach the original stdout.

json_str() {
  local s="$1" out='' c code i
  case "$s" in
    *\\* | *'"'* | *[[:cntrl:]]*) ;;
    *)
      printf '"%s"' "$s"
      return 0
      ;;
  esac
  for ((i = 0; i < ${#s}; i++)); do
    c="${s:i:1}"
    case "$c" in
      '"') out="${out}\\\"" ;;
      \\) out="${out}\\\\" ;;
      $'\n') out="${out}\\n" ;;
      $'\r') out="${out}\\r" ;;
      $'\t') out="${out}\\t" ;;
      $'\b') out="${out}\\b" ;;
      $'\f') out="${out}\\f" ;;
      [[:cntrl:]])
        printf -v code '%d' "'$c"
        if [ "$code" -ge 0 ] && [ "$code" -lt 32 ]; then
          printf -v c '\\u%04x' "$code"
        fi
        out="${out}${c}"
        ;;
      *) out="${out}${c}" ;;
    esac
  done
  printf '"%s"' "$out"
}

json_bool() {
  case "$1" in
    1 | true) printf 'true' ;;
    0 | false) printf 'false' ;;
    *) die "json_bool: invalid value '$1' (expected 0, 1, true or false)" ;;
  esac
}

json_null() {
  printf 'null'
}

json_num() {
  local num_re='^-?(0|[1-9][0-9]*)$'
  [[ "$1" =~ $num_re ]] || die "json_num: invalid integer '$1'"
  printf '%s' "$1"
}

json_arr() {
  local out='' value
  for value in "$@"; do
    out="${out:+${out},}${value}"
  done
  printf '[%s]' "$out"
}

# json_obj <key> <value> [<key> <value>...]
json_obj() {
  local out=''
  [ $(($# % 2)) -eq 0 ] || die "json_obj: expected key and value pairs"
  while [ "$#" -gt 0 ]; do
    out="${out:+${out},}$(json_str "$1"):$2"
    shift 2
  done
  printf '{%s}' "$out"
}

json_enabled() {
  [ -n "${GF_JSON_DIR-}" ]
}

# json_begin <command>: turns on JSON mode for the rest of the run.
json_begin() {
  GF_JSON_COMMAND="$1"
  GF_JSON_DIR="$(mktemp -d "${TMPDIR:-/tmp}/gitflow-json.XXXXXX")" ||
    die "cannot create a temporary directory"
  : >"${GF_JSON_DIR}/result"
  : >"${GF_JSON_DIR}/warnings"
  exec 3>&1 1>&2
  trap 'json_finish "$?"' EXIT
}

# json_result_set <key> <json value>: the last value set for a key wins; keys
# keep the order in which they were first set.
json_result_set() {
  json_enabled || return 0
  printf '%s\t%s\n' "$1" "$2" >>"${GF_JSON_DIR}/result"
}

json_record_warning() {
  json_str "$1" >>"${GF_JSON_DIR}/warnings" 2>/dev/null || return 0
  printf '\n' >>"${GF_JSON_DIR}/warnings" 2>/dev/null || return 0
}

json_record_error() {
  json_str "$1" >"${GF_JSON_DIR}/error" 2>/dev/null || return 0
}

json_finish() {
  local status="$1" dir="${GF_JSON_DIR-}"
  trap - EXIT
  [ -n "$dir" ] || exit "$status"

  local tab=$'\t' keys='' key value i count=0 found result='' warnings='' error ok=true
  local -a names=() values=()
  while IFS="$tab" read -r key value; do
    [ -n "$key" ] || continue
    found=''
    for ((i = 0; i < count; i++)); do
      if [ "${names[i]}" = "$key" ]; then
        found="$i"
        break
      fi
    done
    if [ -n "$found" ]; then
      values[found]="$value"
    else
      names[count]="$key"
      values[count]="$value"
      count=$((count + 1))
    fi
  done <"${dir}/result"
  for ((i = 0; i < count; i++)); do
    keys="${keys:+${keys},}$(json_str "${names[i]}"):${values[i]}"
  done
  result="{${keys}}"

  while IFS= read -r value; do
    [ -z "$value" ] || warnings="${warnings:+${warnings},}${value}"
  done <"${dir}/warnings"

  if [ "$status" -eq 0 ]; then
    error=null
  else
    ok=false
    if [ -s "${dir}/error" ]; then
      error="{\"message\":$(cat "${dir}/error")}"
    else
      error="{\"message\":$(json_str "exited with status ${status}")}"
    fi
  fi

  printf '{"schemaVersion":1,"command":%s,"ok":%s,"exitCode":%s,"result":%s,"warnings":[%s],"error":%s}\n' \
    "$(json_str "$GF_JSON_COMMAND")" "$ok" "$status" "$result" "$warnings" "$error" >&3
  rm -rf "$dir"
  GF_JSON_DIR=
  exit "$status"
}
