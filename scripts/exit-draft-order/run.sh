#!/usr/bin/env bash
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_OS:-} == Linux ]] || exit 2
unset ZDOTDIR HISTFILE
work=$(mktemp -d)
export HOME="$work" TEST_HOME="$work" TMPDIR="$work"
node -e 'require("node:assert/strict").equal(require("node:os").homedir(), process.argv[1])' "$work"
out="$PWD/artifacts/exit-draft-order"
mkdir -p "$out"
git rev-parse HEAD | tee "$out/head.txt"
case "$1" in
  replay)
    npm ci --ignore-scripts --no-audit --no-fund
    nice -n 15 node scripts/exit-draft-order/replay.mjs "$out" 2>&1 | tee "$out/replay.log"
    ;;
  compare)
    echo '28c1205763cf4b19f5a085459a118cf41070a26530fd1163b1516422e9e2e24c  scripts/exit-draft-order/checker.lock' | sha256sum -c -
    cp scripts/exit-draft-order/checker.lock "$work/package-lock.json"
    (
      cd "$work"
      node -e 'const root = require("./package-lock.json").packages[""]; require("node:fs").writeFileSync("package.json", JSON.stringify(root))'
      npm ci --ignore-scripts --no-audit --no-fund
      curl --fail --location --retry 2 --proto '=https' --output tla2tools.jar \
        https://github.com/tlaplus/tlaplus/releases/download/v1.8.0/tla2tools.jar
      echo 'b6cd3c359d6b9f5ee8af6699fb8e0e87606cbbff644954fbe79fd8f4b68da6f7  tla2tools.jar' | sha256sum -c -
    )
    nice -n 15 node scripts/exit-draft-order/compare.mjs "$work" "$out" 2>&1 | tee "$out/compare.log"
    ;;
  *) exit 2 ;;
esac
