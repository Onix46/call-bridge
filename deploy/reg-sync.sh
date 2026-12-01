#!/bin/bash
set -euo pipefail
umask 077
base=/var/www/u3592131/data
repo="$base/callbridge-project"
private="$base/callbridge-private"
[[ "$(id -un)" == u3592131 && "$(realpath "$repo")" == "$repo" && "$(realpath "$private")" == "$private" ]]
exec 8>"$private/sync.lock"
flock -n 8 || exit 0
cd "$repo"
[[ "$(git remote get-url origin)" == git@github.com:Onix46/call-bridge.git ]]
[[ "$(git symbolic-ref --short HEAD)" == main && -z "$(git status --porcelain)" ]]
# Fetch without executing newly fetched code. Advance only to the approved release.
[[ -f "$private/enable-publication" && ! -L "$private/enable-publication" ]] || exit 0
git fetch --no-tags origin refs/heads/main:refs/remotes/origin/main refs/heads/publish-approved:refs/remotes/origin/publish-approved
sha=$(git rev-parse refs/remotes/origin/publish-approved)
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
git merge-base --is-ancestor "$sha" refs/remotes/origin/main
approval=$(cat "$private/enable-publication")
[[ "$approval" == approved-branch-v1 || "$approval" == "$sha" ]] || exit 0
git merge --ff-only "$sha"
[[ "$(git rev-parse HEAD)" == "$sha" && -z "$(git status --porcelain)" ]]
bash "$repo/deploy/reg-publish.sh"
