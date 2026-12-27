#!/usr/bin/env bash
# Read the same Jovie pages cold with each browser: wall ms, and the text each one saw.
set -uo pipefail
blood=$1; out=$2; mkdir -p "$out/pages"; echo 'page,round,tool,ms,exit,chars' > "$out/pages.csv"
read_one() { # name round tool cmd...
  local name=$1 round=$2 tool=$3 f s code; shift 3
  f="$out/pages/$name-$tool-$round.txt"; s=$(date +%s%3N)
  timeout 60 "$@" > "$f" 2> "$f.err"; code=$?
  echo "$name,$round,$tool,$(( $(date +%s%3N) - s )),$code,$(wc -m < "$f")" >> "$out/pages.csv"
}
story=$(node -e 'const e=Object.values(JSON.parse(require("fs").readFileSync(process.argv[1])).entries).filter(x=>x.type==="story");console.log([1,2,3].map(i=>e[Math.floor(e.length*i/4)].id).join(" "))' "$RUNNER_TEMP/sb/index.json")
for round in 1 2 3 4 5; do for id in $story; do
  url="http://127.0.0.1:6006/iframe.html?id=$id&viewMode=story"
  read_one "$id" $round chromium node trial-read.mjs "$url"
  read_one "$id" $round blood "$blood" text "$url"
done; done
for round in 1 2; do for path in "" pricing tim; do
  read_one "live-${path:-home}" $round chromium node trial-read.mjs "https://jov.ie/$path"
  read_one "live-${path:-home}" $round blood "$blood" text "https://jov.ie/$path"
done; done
cat "$out/pages.csv"
