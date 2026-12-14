#!/bin/sh
# Claude Code SubagentStop hook: formats the repo with Prettier.
# Never blocks the agent: always exits 0 and never prints a "decision".

# Ignore the hook JSON payload on stdin.
exec </dev/null

root="${CLAUDE_PROJECT_DIR:-$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)}"
cd "$root" || exit 0

# No-op before `npm install`.
[ -x node_modules/.bin/prettier ] || exit 0

if ! npm run --silent format >/dev/null 2>&1; then
  echo 'format-hook: prettier failed, run "npm run format" to see errors' >&2
fi

exit 0
