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
git pull --ff-only origin main
bash "$repo/deploy/reg-publish.sh"
