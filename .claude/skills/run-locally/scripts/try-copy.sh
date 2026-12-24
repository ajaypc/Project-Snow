#!/usr/bin/env bash
# A second copy of the project with your uncommitted changes, for running on another port.
# Usage: try-copy.sh start | stop
set -euo pipefail
root="$(cd "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")" && pwd)"
copy="$root/.claude/worktrees/try-copy"
cd "$root"

remove() {
  # The links go first, so removing the copy can't reach the real folders.
  rm -f "$copy/node_modules" "$copy/.env.local"
  if [ -e "$copy" ]; then git worktree remove --force "$copy"; fi
}

case "${1:-}" in
  start)
    remove
    git worktree add -q --detach "$copy" HEAD
    git diff --binary HEAD | (cd "$copy" && git apply --allow-empty)
    git ls-files -z -o --exclude-standard | while IFS= read -r -d '' file; do
      mkdir -p "$copy/$(dirname "$file")"
      cp "$file" "$copy/$file"
    done
    ln -s "$root/node_modules" "$copy/node_modules"
    if [ -f .env.local ]; then ln -s "$root/.env.local" "$copy/.env.local"; fi
    echo "Ready: cd $copy && node node_modules/next/dist/bin/next dev -p 3001"
    ;;
  stop) remove; echo "Removed" ;;
  *) echo "Usage: try-copy.sh start | stop" >&2; exit 2 ;;
esac
