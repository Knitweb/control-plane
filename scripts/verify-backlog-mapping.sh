#!/usr/bin/env bash
# Compares a backlog mapping file with the live GitHub issue states.
# Usage: scripts/verify-backlog-mapping.sh [mappings/numerai_signal-legacy.json]
# Needs gh (logged in) and jq. Exits 1 when any issue's state or state_reason drifted.
set -euo pipefail

file="${1:-mappings/numerai_signal-legacy.json}"
repo="$(jq -r '.legacy_repository' "$file")"
drift=0

while IFS=$'\t' read -r number want; do
  have="$(gh api "repos/$repo/issues/$number" --jq '"\(.state)/\(.state_reason // "null")"')"
  if [[ "$have" != "$want" ]]; then
    echo "DRIFT $repo#$number: mapping $want, GitHub $have"
    drift=1
  fi
done < <(jq -r '.issues[] | "\(.number)\t\(.state)/\(.state_reason // "null")"' "$file")

if [[ "$drift" -eq 0 ]]; then
  echo "OK: $(jq '.issues | length' "$file") issues in $file match $repo"
fi
exit "$drift"
