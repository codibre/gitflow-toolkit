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
  status   Show the branch, versions and remote state of the repository
  worktree Create, list and locate one worktree per git-flow branch
  help     Show help for gitflow or for one command

Options:
  -h, --help   Show this help
  --version    Print the toolkit version
  --json       After a command: print its result as one JSON document

Run 'gitflow help <command>' or 'gitflow <command> --help' for details.
EOF_HELP
}

help_command() {
  case "$1" in
    start) help_start ;;
    finish) help_finish ;;
    sync) help_sync ;;
    tag) help_tag ;;
    status) help_status ;;
    worktree) help_worktree ;;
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

With --json, print the result as one JSON document on stdout; messages
go to stderr.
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

With --json, print the result as one JSON document on stdout; messages
go to stderr.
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

With --json, print the result as one JSON document on stdout; messages
go to stderr.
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

With --json, print the result as one JSON document on stdout; messages
go to stderr.
EOF_HELP
}

help_status() {
  cat <<'EOF_HELP'
usage: gitflow status [--fetch] [--json]

Show where the repository is in the flow: current branch and its type,
operation in progress, working tree state, version file, open release and
hotfix branches, the versions 'start release', 'start release --major' and
'start hotfix' would create, the remote, the GitHub CLI state and which
commands can run now (a hint: each command checks again when it runs).

Read-only: never changes the repository, its refs or the remote. Values
that cannot be computed are shown as '-' with a warning on stderr.

  --fetch  Fetch the remote first; by default only local refs are read
  --json   Print the report as one JSON document on stdout
EOF_HELP
}

help_worktree() {
  cat <<'EOF_HELP'
usage: gitflow worktree add <type> <name> [bootstrap options]
       gitflow worktree add release [--major | --version X.Y.Z] [options]
       gitflow worktree add hotfix [bootstrap options]
       gitflow worktree list
       gitflow worktree path <type> <name>
       gitflow worktree remove <type> <name> [--force] [--delete-branch]
                               [--offline]

Work on several branches at once, one directory per branch, without
touching the current working tree. Runs from any worktree of the
repository, or from a container directory that is not a work tree.
<type> <name> may also be written <type>/<name>.

  add feat|bugfix|chore|docs <name>
      Fetch, then add a worktree for <type>/<name>: a new branch from the
      remote develop branch (no upstream, as 'gitflow start'), the existing
      local branch, or a local branch tracking the remote one. Prints the
      path as the last line.
  add release [--major | --version X.Y.Z]
  add hotfix
      Same rules as 'gitflow start release|hotfix', with the branch created
      in a new worktree: the version bump is committed and pushed there. A
      failure before the push removes the worktree and the branch.
  add release|hotfix <X.Y.Z>
      Add a worktree for that existing branch; nothing is bumped or pushed.
  list
      Show every worktree with its branch, type and state (clean, dirty,
      detached, locked, prunable). Never fetches.
  path <type> <name>
      Print the worktree of the branch, or where 'add' would put it and
      exit 1. release and hotfix take a version as <name>.
  remove <type> <name>
      Remove the worktree when it has no local changes and every commit of
      the branch is in the remote develop (main for release and hotfix),
      directly or as an equal patch (rebase merges count). Fetches first.
      --force          Skip both checks (squash merges need it)
      --delete-branch  Also delete the local branch; never a remote one
      --offline        Check against the remote-tracking refs, no fetch

Bootstrap, after add (running the same add again resumes it):
  1. Submodules at the commits recorded on the branch (worktree_submodules).
  2. The repository hook (worktree_post_create), only for trusted
     repositories: 'git config gitflow.trustHooks true', or --trust-hooks.
     Trusting runs whatever that file contains on the branch.
  3. The user hook: 'git config --global gitflow.worktreePostCreate <cmd>'.
  Hooks run in the new worktree with GITFLOW_WORKTREE_PATH, GITFLOW_BRANCH,
  GITFLOW_TYPE, GITFLOW_NAME, GITFLOW_BASE and GITFLOW_LAYOUT set, and must
  be safe to run twice.
  --no-bootstrap  Skip every step     --no-hooks     Skip both hooks
  --trust-hooks   Run the repository hook this time

Layouts:
  container  A bare repository (usually <dir>/.bare, or a .git file that
             points to it) whose directory holds the worktrees: <dir>.
  clone      A normal clone: worktrees go to the sibling directory
             <clone>.worktrees.

Configuration (.gitflow-toolkit; read from the remote develop branch when
run from a container directory):
  worktree_root=<dir>      Root relative to the container directory, or to
                           the parent of the clone (default: see layouts)
  worktree_path=<pattern>  Path under the root (default {type}/{name});
                           placeholders {type}, {name} and {branch}
  worktree_submodules=auto|always|never   (default auto: when .gitmodules
                           exists)
  worktree_post_create=<path>  Repository hook, relative to the worktree

  --json   Print the result as one JSON document on stdout
EOF_HELP
}

help_help() {
  cat <<'EOF_HELP'
usage: gitflow help [<command>]

Show the overall usage, or the help of <command>. Same as
'gitflow --help' and 'gitflow <command> --help'.
EOF_HELP
}
