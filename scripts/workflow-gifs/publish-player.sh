#!/usr/bin/env bash
# Puts the committed workflows/ folder on GitHub Pages: branch gh-pages of the given remote, holding only that folder.
# Usage: publish-player.sh <remote>
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
remote="${1:?Say which remote, for example: publish-player.sh fork}"
index="$(mktemp -u)"; trap 'rm -f "$index"' EXIT
export GIT_INDEX_FILE="$index"
git read-tree HEAD:workflows
# Serve the files as they are, and tell Vercel this branch isn't a version of the app.
git update-index --add --cacheinfo "100644,$(git hash-object -w --stdin </dev/null),.nojekyll"
git update-index --add --cacheinfo "100644,$(echo '{ "git": { "deploymentEnabled": false } }' | git hash-object -w --stdin),vercel.json"
parent="$(git ls-remote "$remote" refs/heads/gh-pages | cut -f1)"
[ -z "$parent" ] || git fetch -q "$remote" gh-pages
commit="$(git commit-tree "$(git write-tree)" ${parent:+-p "$parent"} -m "Workflow player from $(git rev-parse --short HEAD)")"
git push "$remote" "$commit:refs/heads/gh-pages"
