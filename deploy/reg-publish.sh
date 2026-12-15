#!/bin/bash
set -euo pipefail
umask 077
base=/var/www/u3592131/data
repo="$base/callbridge-project"
private="$base/callbridge-private"
site="$base/www/xn--80ab3bgmd.xn--p1ai"
php=/opt/php/8.3/bin/php
[[ "$(id -un)" == u3592131 && "$(realpath "$repo")" == "$repo" && "$(realpath "$private")" == "$private" && "$(realpath "$site")" == "$site" ]]
exec 9>"$private/publish.lock"
flock -n 9 || exit 0
# Explicit first-time authorization. Never publish on a mere git pull.
[[ -f "$private/enable-publication" && ! -L "$private/enable-publication" ]] || { echo 'Publication disabled'; exit 0; }
cd "$repo"
[[ "$(git remote get-url origin)" == git@github.com:Onix46/call-bridge.git ]]
[[ "$(git symbolic-ref --short HEAD)" == main ]]
[[ -z "$(git status --porcelain)" ]]
sha=$(git rev-parse HEAD)
[[ "$sha" =~ ^[0-9a-f]{40}$ ]]
# Only deploy releases explicitly approved by a local marker containing the commit SHA.
approval=$(cat "$private/enable-publication")
if [[ "$approval" == 'approved-branch-v1' ]]; then
 git fetch --no-tags origin refs/heads/publish-approved:refs/remotes/origin/publish-approved
 [[ "$(git rev-parse refs/remotes/origin/publish-approved)" == "$sha" ]] || { echo 'Commit not approved for publication'; exit 0; }
else
 [[ "$approval" == "$sha" ]] || { echo 'Commit not approved for publication'; exit 0; }
fi
[[ ! -L "$private/published-sha" ]]
if [[ -f "$private/published-sha" && "$(cat "$private/published-sha")" == "$sha" ]]; then exit 0; fi
stage=$(mktemp -d "$private/release.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
mkdir "$stage/app"
cp -R licensing/src licensing/public "$stage/app/"
cp deploy/reg-host-config.php "$stage/app/config.php"
while IFS= read -r -d '' f; do "$php" -l "$f"; done < <(find "$stage/app" -type f -name '*.php' -print0)
"$php" -r 'require $argv[1]; cbHostConfig(); $db=new PDO(getenv("CB_DB_DSN"),getenv("CB_DB_USER"),getenv("CB_DB_PASSWORD")); if($db->query("SELECT DATABASE()")->fetchColumn()!=="u3592131_callbridge"||count($db->query("SHOW TABLES")->fetchAll())!==19)exit(1); $db->query("SELECT gateway,workstation,widget,phone,route,test FROM installation_onboarding LIMIT 0"); $db->query("SELECT id,created_at,email,message,image_type,image FROM support_feedback LIMIT 0"); $db->query("SELECT order_id,shop_id,request_json,payment_id FROM billing_yookassa LIMIT 0"); $db->query("SELECT monthly_price_override_kopecks FROM accounts LIMIT 0"); $db->query("SELECT next_seats,next_until FROM subscriptions LIMIT 0"); $db->query("SELECT base_next_seats,base_next_until FROM billing_orders LIMIT 0"); $k=base64_decode(getenv("CB_SIGNING_KEY"),true); if(!is_string($k)||strlen($k)!==SODIUM_CRYPTO_SIGN_SECRETKEYBYTES)exit(1); echo "Preflight OK\n";' "$stage/app/config.php"
# PHP source and config stay outside document root. Public index only delegates.
# Refuse unexpected public files, including symlinks. No deletion of unknown files.
while IFS= read -r -d '' item; do
 [[ ! -L "$item" && -f "$item" ]] || { echo 'Unexpected public entry'; exit 1; }
 case "$(basename "$item")" in index.html|index.php|site.css|site-motion.js|.htaccess) ;; *) echo 'Unexpected public file'; exit 1;; esac
done < <(find "$site" -mindepth 1 -maxdepth 1 -print0)
backup=$(mktemp -d "$private/site-backup.XXXXXXXX")
cp -a "$site/." "$backup/"
release=$(mktemp -d "$private/app-$sha.XXXXXXXX")
mv "$stage/app/"* "$release/"
# Apache serves only these three files; no repository, database or credentials are copied.
printf '%s\n' '<?php' 'ini_set("display_errors", "0");' "header('X-Call-Bridge-Release: $sha');" "require '$release/config.php';" 'try { cbHostConfig(); } catch (Throwable $e) { http_response_code(503); exit("Service unavailable"); }' "require '$release/public/index.php';" > "$stage/index.php"
cp "$release/public/.htaccess" "$stage/.htaccess"
cp "$release/public/site.css" "$stage/site.css"
cp "$release/public/site-motion.js" "$stage/site-motion.js"
"$php" -l "$stage/index.php"
# Existing index.html retained in backup; DirectoryIndex selects PHP.
# Roll back only our three managed files on error.
rollback(){
 for f in index.php site.css site-motion.js .htaccess; do
  rm -f -- "$site/$f.cb-new"
  if [[ -f "$backup/$f" ]]; then cp -p "$backup/$f" "$site/$f"; else rm -f -- "$site/$f"; fi
 done
}
trap 'rollback; rm -rf -- "$stage"' ERR
for f in site.css site-motion.js index.php .htaccess; do install -m 644 "$stage/$f" "$site/$f.cb-new"; mv -f "$site/$f.cb-new" "$site/$f"; done
# HTTPS check with verified system trust, no redirects and no secrets.
status=$(curl --fail --silent --show-error --max-time 20 -D "$stage/headers" -o "$stage/response" -w '%{http_code}' https://xn--80ab3bgmd.xn--p1ai/)
[[ "$status" == 200 ]]
tr -d '\r' < "$stage/headers" | grep -Fix "X-Call-Bridge-Release: $sha"
grep -q 'Call Bridge' "$stage/response"
for asset in site.css site-motion.js; do
 curl --fail --silent --show-error --max-time 20 -o "$stage/remote-$asset" "https://xn--80ab3bgmd.xn--p1ai/$asset?v=$sha"
 cmp "$stage/$asset" "$stage/remote-$asset"
done
# An unregistered bearer must reach the licensing code without issuing a lease.
probe_token=$("$php" -r 'echo bin2hex(random_bytes(32));')
probe_status=$(curl --silent --show-error --max-time 20 -o "$stage/lease-probe" -w '%{http_code}' \
 -H 'Content-Type: application/json' -H "Authorization: Bearer $probe_token" \
 --data '{"seat":"f065338a-a5ed-476f-8bf5-93fc53b06a15"}' \
 https://xn--80ab3bgmd.xn--p1ai/v1/lease)
if [[ "$probe_status" != 403 ]] || ! grep -Fxq '{"error":"Invalid credentials"}' "$stage/lease-probe"; then
 echo "License endpoint check failed (HTTP $probe_status)" >&2
 false
fi
printf '%s\n' "$sha" > "$private/published-sha"
trap - ERR
echo "Published $sha; backup $backup"
