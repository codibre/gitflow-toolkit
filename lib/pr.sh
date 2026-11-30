# shellcheck shell=bash
# Pull requests through the GitHub CLI, or a printed fallback when gh is
# missing or not authenticated. Never pushes: callers push the head first.

pr_gh_ready() {
  command -v gh >/dev/null 2>&1 || return 1
  if ! gh auth status >/dev/null 2>&1; then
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
  else
    info "Open a pull request from '${head}' into '${base}' on your git host."
  fi
}

pr_open() {
  local base="$1" head="$2" title="$3" body="$4" existing created

  if ! pr_gh_ready; then
    pr_print_fallback "$base" "$head"
    return 0
  fi

  existing="$(gh pr list --head "$head" --base "$base" --state open --json url --jq '.[0].url')" ||
    die "could not look up pull requests from '${head}' into '${base}'"
  if [ -n "$existing" ]; then
    info "Pull request already open: ${existing}"
    return 0
  fi

  created="$(gh pr create --base "$base" --head "$head" --title "$title" --body "$body")" ||
    die "could not open a pull request from '${head}' into '${base}'"
  info "Pull request opened: $(pr_last_line "$created")"
}
