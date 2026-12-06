#!/usr/bin/env bash
set -euo pipefail

: "${ANDROID_HOME:?Set the Android SDK path.}"
: "${CB_ANDROID_KEYSTORE:?Set the path to the release keystore outside the checkout.}"
: "${CB_ANDROID_KEY_ALIAS:?Set the release key alias.}"
: "${CB_ANDROID_STORE_PASSWORD:?Provide the keystore password through the environment.}"
: "${CB_ANDROID_KEY_PASSWORD:?Provide the private key password through the environment.}"
: "${CB_ANDROID_CERT_SHA256:?Set the approved certificate SHA-256 without separators.}"
if [[ ! "$CB_ANDROID_CERT_SHA256" =~ ^[[:xdigit:]]{64}$ ]]; then
    echo 'Invalid approved certificate fingerprint.' >&2
    exit 1
fi

root=$(cd -- "$(dirname -- "$0")/.." && pwd)
out=$(realpath -m -- "${1:-$PWD/CallBridge-Android-release.apk}")
if [[ -e "$out" ]]; then
    echo 'Choose an unused output path.' >&2
    exit 1
fi

tools="$ANDROID_HOME/build-tools/35.0.0"
if [[ ! -x "$tools/apksigner" || ! -x "$tools/zipalign" ]]; then
    echo 'Install Android SDK Build Tools 35.0.0.' >&2
    exit 1
fi

stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
env -u CB_ANDROID_STORE_PASSWORD -u CB_ANDROID_KEY_PASSWORD gradle -p "$root/android" assembleRelease
"$tools/zipalign" -P 16 -f 4 "$root/android/app/build/outputs/apk/release/app-release-unsigned.apk" "$stage/aligned.apk"
"$tools/apksigner" sign --ks "$CB_ANDROID_KEYSTORE" --ks-key-alias "$CB_ANDROID_KEY_ALIAS" \
    --ks-pass env:CB_ANDROID_STORE_PASSWORD --key-pass env:CB_ANDROID_KEY_PASSWORD \
    --out "$stage/signed.apk" "$stage/aligned.apk"
report=$("$tools/apksigner" verify --print-certs "$stage/signed.apk")
if ! printf '%s\n' "$report" | grep -Fixqi "Signer #1 certificate SHA-256 digest: $CB_ANDROID_CERT_SHA256"; then
    echo 'The APK was signed by a different key.' >&2
    exit 1
fi
install -m 644 "$stage/signed.apk" "$out"
sha256sum "$out"
