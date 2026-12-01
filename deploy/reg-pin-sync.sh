#!/bin/bash
set -euo pipefail
umask 077
base=/var/www/u3592131/data
repo="$base/callbridge-project"
private="$base/callbridge-private"
[[ "$(id -un)" == u3592131 && "$(realpath "$repo")" == "$repo" && "$(realpath "$private")" == "$private" ]]
cd "$repo"
[[ "$(git remote get-url origin)" == git@github.com:Onix46/call-bridge.git && -z "$(git status --porcelain)" ]]
git fetch --no-tags origin refs/heads/publish-approved:refs/remotes/origin/publish-approved
sha=$(git rev-parse HEAD)
[[ "$sha" == "$(git rev-parse refs/remotes/origin/publish-approved)" ]]
[[ "$(cat "$private/published-sha")" == "$sha" ]]
[[ ! -L "$private/reg-sync.sh" ]]
tmp=$(mktemp "$private/sync-runner.XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
cp "$repo/deploy/reg-sync.sh" "$tmp"
bash -n "$tmp"
chmod 700 "$tmp"
mv -f "$tmp" "$private/reg-sync.sh"
echo "Approved sync runner installed. Cron must explicitly point to private/reg-sync.sh."
