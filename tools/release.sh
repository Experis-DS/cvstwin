#!/usr/bin/env bash
# Release: bump version, check the changelog, commit, tag, print the push command.
#
#   tools/release.sh <patch|minor|major|x.y.z> [-m "message"] [-F message-file] [--no-check]
#
# Steps
#   1. typecheck (skip with --no-check)
#   2. npm version <bump> --no-git-tag-version   → package.json
#   3. CHANGELOG.md must have a "## x.y.z" heading for the new version
#   4. git add -A && git commit                  → message from -m / -F, else the changelog entry title
#   5. git tag vx.y.z
#   6. print the push command (never pushes by itself)
set -euo pipefail
cd "$(dirname "$0")/.."

bump="${1:-}"; shift || true
msg=""; msgfile=""; check=1
while [ $# -gt 0 ]; do
  case "$1" in
    -m) msg="$2"; shift 2 ;;
    -F) msgfile="$2"; shift 2 ;;
    --no-check) check=0; shift ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
done
[ -n "$bump" ] || { echo "usage: tools/release.sh <patch|minor|major|x.y.z> [-m msg | -F file] [--no-check]" >&2; exit 2; }

if [ "$check" = 1 ]; then npm run -s typecheck; fi

cur="$(node -p "require('./package.json').version")"
if [ "$bump" != "$cur" ]; then npm version "$bump" --no-git-tag-version >/dev/null; fi   # re-running after a failed step is fine
ver="$(node -p "require('./package.json').version")"

grep -Eq "^## $ver( |$)" CHANGELOG.md || { echo "CHANGELOG.md has no '## $ver' entry — add it, then re-run." >&2; git checkout -- package.json; exit 1; }
title="$(awk -v v="$ver" '$0 ~ "^## "v {sub(/^## [^ ]+ *[—-]* */, ""); print; exit}' CHANGELOG.md)"

git add -A
if [ -n "$msgfile" ]; then git commit -q -F "$msgfile"
elif [ -n "$msg" ]; then git commit -q -m "$msg"
else git commit -q -m "v$ver — ${title:-release}"
fi
git tag -a "v$ver" -m "v$ver"

echo
echo "released v$ver ($(git rev-parse --short HEAD)) — push with:"
echo
echo "  cd $(pwd) && git push --follow-tags origin main"
echo
