#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "$0")/.." && pwd)
version=$(node -p 'require(process.argv[1]).version' "$root/extension/manifest.json")
out=$(realpath -m -- "${1:-$PWD/CallBridge-Widget-$version-store.zip}")
if [[ -e "$out" ]]; then
    echo 'Choose an unused output path.' >&2
    exit 1
fi

stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
(
    cd "$root/extension"
    zip -q -X "$stage/widget.zip" manifest.json popup.html popup.css popup.js worker.js widget.mjs chat-read.mjs icon.png
)
unzip -tq "$stage/widget.zip"
install -m 644 "$stage/widget.zip" "$out"
sha256sum "$out"
