#!/usr/bin/env bash
set -euo pipefail
model=.agents/skills/save-conflicts
sync=$(sed -nE 's/^Sync: ([0-9a-f]{40})$/\1/p' "$model/SKILL.md")
[[ "$sync" =~ ^[0-9a-f]{40}$ ]] || { echo 'Missing save-conflicts Sync commit'; exit 1; }
git diff --quiet "$sync" -- src/obsidian/document-store.ts src/core/commands.ts || {
  echo 'Reconcile Save.tla and save-race.test.mjs before advancing save-conflicts Sync.'
  exit 1
}
if [[ "${1:-}" == --sync-only ]]; then exit 0; fi

mkdir -p artifacts
out=$(mktemp -d "$PWD/artifacts/save-conflicts.XXXXXXXX")
echo "TLC logs: $out"
cp "$model"/Save.{tla,cfg} "$out/"
cd "$out"
curl --fail --location --retry 2 --proto '=https' --output tla2tools.jar \
  https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar
echo 'b6cd3c359d6b9f5ee8af6699fb8e0e87606cbbff644954fbe79fd8f4b68da6f7  tla2tools.jar' | sha256sum -c -
tlc() {
  java -XX:+UseParallelGC -cp tla2tools.jar tlc2.TLC -workers 1 -config "$1" Save
}
sed 's/CheckSource = TRUE/CheckSource = FALSE/' Save.cfg > Broken.cfg
if tlc Broken.cfg > broken.log 2>&1; then
  echo 'Missing counterexample with the Vault.process guard removed'
  exit 1
fi
cat broken.log
grep -Fq 'Invariant PreserveExternal is violated' broken.log
tlc Save.cfg | tee verified.log
grep -Fq 'Model checking completed. No error has been found.' verified.log
