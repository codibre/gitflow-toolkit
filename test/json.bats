#!/usr/bin/env bats

load helpers/common

setup() {
  common_setup
}

json_run() {
  local script="$1"
  shift
  # shellcheck disable=SC2016 # expanded by the inner shell
  run --separate-stderr "${GITFLOW_TEST_BASH:-bash}" -c '
    set -euo pipefail
    . "$GITFLOW_ROOT/lib/core.sh"
    . "$GITFLOW_ROOT/lib/json.sh"
    '"${script}" _ "$@"
}

# Decodes a JSON string literal and prints it with a trailing marker, so
# trailing newlines survive the command substitution.
json_decode() {
  python3 -I -c 'import json, sys; sys.stdout.write(json.loads(sys.argv[1]) + "|")' "$1"
}

@test "json_str escapes quotes, backslashes and whitespace controls" {
  local text=$'say "hi" \\ path\\to\n\ttab\rcr'

  json_run 'json_str "$1"' "$text"

  [ "$status" -eq 0 ]
  [ -z "$stderr" ]
  [ "$output" = '"say \"hi\" \\ path\\to\n\ttab\rcr"' ]
  [ "$(json_decode "$output")" = "${text}|" ]
}

@test "json_str escapes every other control character as \\u00XX" {
  local text=$'a\001b\037c\bd\fe\033f'

  json_run 'json_str "$1"' "$text"

  [ "$status" -eq 0 ]
  [ "$output" = '"a\u0001b\u001fc\bd\fe\u001bf"' ]
  [ "$(json_decode "$output")" = "${text}|" ]
}

@test "json_str keeps UTF-8 text as is" {
  local text='é 日本 ✓'

  json_run 'json_str "$1"' "$text"

  [ "$status" -eq 0 ]
  [ "$output" = '"é 日本 ✓"' ]
  [ "$(json_decode "$output")" = "${text}|" ]
}

@test "json_str keeps UTF-8 text under the C locale" {
  local text=$'é\001日本'

  LC_ALL=C json_run 'json_str "$1"' "$text"

  [ "$status" -eq 0 ]
  [ "$(json_decode "$output")" = "${text}|" ]
}

@test "json_str handles empty strings and trailing newlines" {
  json_run 'json_str ""; printf " "; json_str "$1"' $'line\n\n'

  [ "$status" -eq 0 ]
  [ "$output" = '"" "line\n\n"' ]
}

@test "json_bool, json_null and json_num print JSON scalars" {
  json_run 'json_bool true; json_bool 1; json_bool false; json_bool 0; json_null; json_num 0; json_num 42; json_num -7'

  [ "$status" -eq 0 ]
  [ "$output" = 'truetruefalsefalsenull042-7' ]
}

@test "json_bool and json_num reject invalid values" {
  json_run 'json_bool yes'
  [ "$status" -eq 1 ]
  [[ "$stderr" == "gitflow: error: "*"yes"* ]]

  json_run 'json_num 1.5'
  [ "$status" -eq 1 ]
  [[ "$stderr" == "gitflow: error: "*"1.5"* ]]
}

@test "json_arr and json_obj compose already-encoded values" {
  json_run '
    json_arr; printf " "
    json_obj; printf " "
    json_arr "$(json_str a)" "$(json_num 1)" "$(json_null)"; printf " "
    json_obj name "$(json_str "x\"y")" list "$(json_arr "$(json_bool true)")" nested "$(json_obj k "$(json_null)")"
  '

  [ "$status" -eq 0 ]
  [ "$output" = '[] {} ["a",1,null] {"name":"x\"y","list":[true],"nested":{"k":null}}' ]
}

@test "json_obj rejects a key without a value" {
  json_run 'json_obj a 1 b'

  [ "$status" -eq 1 ]
  [[ "$stderr" == "gitflow: error: "* ]]
}

@test "json_enabled is false until json_begin runs" {
  json_run 'if json_enabled; then echo on; else echo off; fi'

  [ "$status" -eq 0 ]
  [ "$output" = off ]
}

@test "the collector prints one envelope on stdout and moves other output to stderr" {
  json_run '
    json_begin demo
    json_enabled
    info "human message"
    json_result_set name "$(json_str first)"
    json_result_set count "$(json_num 1)"
    json_result_set name "$(json_str last)"
  '

  [ "$status" -eq 0 ]
  [ "$output" = '{"schemaVersion":1,"command":"demo","ok":true,"exitCode":0,"result":{"name":"last","count":1},"warnings":[],"error":null}' ]
  [ "$stderr" = "human message" ]
}

@test "the collector reports an empty result as an empty object" {
  json_run 'json_begin demo'

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" result)" = '{}' ]
}

@test "warnings from the shell and from subshells are collected in order" {
  json_run '
    json_begin demo
    warn "first \"one\""
    value="$(warn second; echo x)"
    ( warn third )
  '

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" warnings)" = '["first \"one\"","second","third"]' ]
  [ "${#lines[@]}" -eq 1 ]
  [ "$stderr" = $'gitflow: warning: first "one"\ngitflow: warning: second\ngitflow: warning: third' ]
}

@test "die records the error and keeps the partial result" {
  json_run '
    json_begin demo
    json_result_set branch "$(json_str release/1.5.0)"
    json_result_set pushed "$(json_bool false)"
    die "could not push"
  '

  [ "$status" -eq 1 ]
  [ "$output" = '{"schemaVersion":1,"command":"demo","ok":false,"exitCode":1,"result":{"branch":"release/1.5.0","pushed":false},"warnings":[],"error":{"message":"could not push"}}' ]
  [ "$stderr" = "gitflow: error: could not push" ]
}

@test "die inside a command substitution still reaches the single document" {
  json_run '
    json_begin demo
    value="$(die "inner failure")"
    echo "not reached: $value"
  '

  [ "$status" -eq 1 ]
  [ "${#lines[@]}" -eq 1 ]
  [ "$(json_value "$output" error.message)" = '"inner failure"' ]
  [ "$(json_value "$output" exitCode)" = 1 ]
}

@test "usage_error reports exit code 2" {
  json_run 'json_begin demo; usage_error "usage: gitflow demo"'

  [ "$status" -eq 2 ]
  [ "$(json_value "$output" ok)" = false ]
  [ "$(json_value "$output" exitCode)" = 2 ]
  [ "$(json_value "$output" error.message)" = '"usage: gitflow demo"' ]
}

@test "an unexpected failure is reported with its exit status" {
  json_run 'json_begin demo; ( exit 3 )'

  [ "$status" -eq 3 ]
  [ "$(json_value "$output" ok)" = false ]
  [ "$(json_value "$output" exitCode)" = 3 ]
  [ "$(json_value "$output" error.message)" = '"exited with status 3"' ]
}

@test "an error recorded by a subshell is ignored when the command succeeds" {
  json_run 'json_begin demo; ( die "tolerated" ) || true'

  [ "$status" -eq 0 ]
  [ "$(json_value "$output" ok)" = true ]
  [ "$(json_value "$output" error)" = null ]
}

@test "the collector removes its temporary directory" {
  export TMPDIR="${BATS_TEST_TMPDIR}/tmp"
  mkdir -p "$TMPDIR"

  json_run 'json_begin demo; json_result_set a "$(json_num 1)"'
  [ "$status" -eq 0 ]
  [ -z "$(ls -A "$TMPDIR")" ]

  json_run 'json_begin demo; die boom'
  [ "$status" -eq 1 ]
  [ -z "$(ls -A "$TMPDIR")" ]
}
