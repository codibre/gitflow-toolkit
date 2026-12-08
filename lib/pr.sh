# shellcheck shell=bash
# Pull requests through the GitHub CLI, or a printed fallback when gh is
# missing or not authenticated. Never pushes: callers push the head first.
# In JSON mode the outcome is recorded as the pullRequest and compareUrl
# result fields.

# JSON mode captures gh output, so color and forced TTY output are turned off.
pr_gh() {
  if json_enabled; then
    (
      unset GH_FORCE_TTY
      NO_COLOR=1 exec gh "$@"
    )
  else
    gh "$@"
  fi
}

pr_gh_ready() {
  command -v gh >/dev/null 2>&1 || return 1
  if ! pr_gh auth status >/dev/null 2>&1; then
    warn "gh is not authenticated; run 'gh auth login' to open pull requests automatically"
    return 1
  fi
}

pr_last_line() {
  local line last=""
  while IFS= read -r line || [ -n "$line" ]; do
    [ -n "$line" ] && last="$line"
  done <<EOF_LINES
$1
EOF_LINES
  printf '%s\n' "$last"
}

pr_print_fallback() {
  local base="$1" head="$2" web_url
  web_url="$(git_remote_web_url)"
  if [ -n "$web_url" ]; then
    info "Open the pull request at: ${web_url}/compare/${base}...${head}?expand=1"
    pr_result '' '' "${web_url}/compare/${base}...${head}?expand=1"
  else
    info "Open a pull request from '${head}' into '${base}' on your git host."
    pr_result '' '' ''
  fi
}

# pr_result <url> <created|existing> <compare url>: empty values are null.
pr_result() {
  json_enabled || return 0
  local pr=null compare=null
  [ -z "$1" ] || pr="$(json_obj url "$(json_str "${1%$'\r'}")" state "$(json_str "$2")")"
  [ -z "$3" ] || compare="$(json_str "$3")"
  json_result_set pullRequest "$pr"
  json_result_set compareUrl "$compare"
}

pr_open() {
  local base="$1" head="$2" title="$3" body="$4" existing created

  if ! pr_gh_ready; then
    pr_print_fallback "$base" "$head"
    return 0
  fi

  existing="$(pr_gh pr list --head "$head" --base "$base" --state open --json url --jq '.[0].url')" ||
    die "could not look up pull requests from '${head}' into '${base}'"
  if [ -n "$existing" ]; then
    info "Pull request already open: ${existing}"
    pr_result "$existing" existing ''
    return 0
  fi

  created="$(pr_gh pr create --base "$base" --head "$head" --title "$title" --body "$body")" ||
    die "could not open a pull request from '${head}' into '${base}'"
  created="$(pr_last_line "$created")"
  info "Pull request opened: ${created}"
  pr_result "$created" created ''
}
