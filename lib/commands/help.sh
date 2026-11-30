# shellcheck shell=bash
# gitflow help [<command>]: overall usage and per-command help. bin/gitflow
# also routes -h/--help here, before any command runs, so reading help never
# needs a git repository.

cmd_help() {
  case "$#" in
    0) help_overall ;;
    1) help_command "$1" ;;
    *) usage_error "usage: gitflow help [<command>]" ;;
  esac
}

help_overall() {
  cat <<'EOF_HELP'
gitflow - a language-agnostic git-flow CLI that never merges.

usage: gitflow <command> [options]

Commands:
  start    Create a feat, bugfix, chore, docs, release or hotfix branch
  finish   Push the current branch and open its pull request
  sync     Open the back-merge pull request from main
  tag      Tag main with the version of its committed version file
  help     Show help for gitflow or for one command

Options:
  -h, --help   Show this help
  --version    Print the toolkit version

Run 'gitflow help <command>' or 'gitflow <command> --help' for details.
EOF_HELP
}

help_command() {
  case "$1" in
    start) help_start ;;
    finish) help_finish ;;
    sync) help_sync ;;
    tag) help_tag ;;
    help) help_help ;;
    *) usage_error "unknown command '$1'" ;;
  esac
}

help_start() {
  cat <<'EOF_HELP'
usage: gitflow start feat|bugfix|chore|docs <name>
       gitflow start release [--major | --version X.Y.Z]
       gitflow start hotfix

Create a branch from the remote base after fetching it. Needs a git
repository with the configured remote and a clean working tree.

  feat|bugfix|chore|docs <name>
      Create and check out <type>/<name> from the remote develop branch.
      <name> must match ^[a-z0-9][a-z0-9._-]*$. Nothing is pushed.

  release [--major | --version X.Y.Z]
      Create release/X.Y.Z from the remote develop branch with the next
      minor version, commit "chore(release): bump version to X.Y.Z" and
      push the branch. Fails if another release/* is open on the remote.

      --major          Bump to the next major version instead
      --version X.Y.Z  Use this version; it must be greater than the
                       current one

  hotfix
      Create hotfix/X.Y.Z from the remote main branch with the next free
      patch version, commit the version bump and push the branch.

Configuration (.gitflow-toolkit): main_branch, develop_branch, remote,
tag_prefix, version_adapter, version_file.
EOF_HELP
}

help_finish() {
  cat <<'EOF_HELP'
usage: gitflow finish

Push the current branch and open its pull request. Needs a clean working
tree. The toolkit never merges: merging is up to you.

  release/X.Y.Z, hotfix/X.Y.Z
      Pull request into main titled "chore(release): X.Y.Z". Merge it
      with a merge commit, then run 'gitflow tag' and 'gitflow sync'.

  feat|bugfix|chore|docs/<name>
      Pull request into develop listing the branch commits. Merge it
      with rebase.

Uses an authenticated gh when available and prints the pull request URL
(or the one already open). Without gh, prints the compare URL (GitHub
remotes) or the source and target branches instead.
EOF_HELP
}

help_sync() {
  cat <<'EOF_HELP'
usage: gitflow sync

Open the back-merge pull request from main into the open release/* branch,
or into develop when no release is open. Merge it with a merge commit.

Prints that nothing needs syncing when the target already contains main.
Works only with remote refs and never pushes, so it runs from any branch.
Same gh fallback as 'gitflow finish'.
EOF_HELP
}

help_tag() {
  cat <<'EOF_HELP'
usage: gitflow tag

On main: read the version from the version file committed at HEAD, create
the annotated tag <tag_prefix>X.Y.Z (message "Release X.Y.Z") and push it.

Idempotent: does nothing if the tag already points to HEAD; fails if it
exists on another commit. Meant to run in CI after a release or hotfix
pull request is merged.
EOF_HELP
}

help_help() {
  cat <<'EOF_HELP'
usage: gitflow help [<command>]

Show the overall usage, or the help of <command>. Same as
'gitflow --help' and 'gitflow <command> --help'.
EOF_HELP
}
