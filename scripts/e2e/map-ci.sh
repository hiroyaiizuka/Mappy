#!/usr/bin/env bash
set -euo pipefail
[[ "$GITHUB_ACTIONS" == true && "$RUNNER_ENVIRONMENT" == github-hosted && "$RUNNER_OS" == Linux ]]
[[ "$PWD" == "$GITHUB_WORKSPACE" && ! -e test-vault && ! -L test-vault ]]
mkdir -p artifacts
mkdir artifacts/map-save
scratch=$(mktemp -d "$RUNNER_TEMP/mappy.XXXXXXXX")
export HOME="$scratch/home" MAPPY_CI_HOME="$scratch/home" MAPPY_E2E_PORT=9231
export XDG_CONFIG_HOME="$HOME/.config" XDG_CACHE_HOME="$HOME/.cache" XDG_DATA_HOME="$HOME/.local/share"
unset MAPPY_E2E_VAULT
profile="$HOME/profile"
mkdir -p "$profile"
pid=
stop() {
  if [[ -n "$pid" ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" || true
    pid=
  fi
}
cleanup() {
  stop
  rm -r -- "$scratch"
  if [[ -f test-vault/.mappy-generated && ! -L test-vault ]]; then
    rm -r -- test-vault
  fi
}
trap cleanup EXIT
node -e 'if(require("node:os").homedir() !== process.env.MAPPY_CI_HOME) process.exit(1)'
node scripts/prepare-test-vault.mjs
[[ "$(git rev-parse HEAD)" == "$MAPPY_CHECKED_SHA" ]]
node -e 'console.log(JSON.stringify({updateDisabled:true,vaults:{"abcd1234abcd1234":{path:require("node:path").resolve("test-vault"),ts:Date.now(),open:true}}}))' > "$profile/obsidian.json"

curl --fail --location --retry 2 --proto '=https' --output "$scratch/app.deb" \
  https://github.com/obsidianmd/obsidian-releases/releases/download/v1.15.1/obsidian_1.15.1_amd64.deb
echo "f77b6dfc8c040214f2febad2b1b9b051b6a838a47b0f4fb90a31cfcb79b8fcec  $scratch/app.deb" | sha256sum -c -
dpkg-deb -x "$scratch/app.deb" "$scratch/app"
"$scratch/app/opt/Obsidian/obsidian" --user-data-dir="$profile" --use-mock-keychain --password-store=basic \
  --disable-gpu --lang=en-US --remote-debugging-address=127.0.0.1 --remote-debugging-port="$MAPPY_E2E_PORT" &
pid=$!
timeout 180 node scripts/e2e/map-save.mjs
kill -0 "$pid"
stop
node scripts/e2e/map-proof.mjs
