#!/usr/bin/env bash
# Pins every `image:` in the given Compose files to an immutable digest.
#
#   scripts/pin-image-digests.sh FILE...          resolve name:tag to name:tag@sha256:<digest>
#                                                 with `docker buildx imagetools inspect` and
#                                                 rewrite the files in place (re-pins if pinned)
#   scripts/pin-image-digests.sh --check FILE...  resolve nothing; exit 1 if an image has no digest
#
# The digest is the multi-platform index digest the registry serves for the tag at the time
# of the run. Review the diff before committing: a pin is a statement that this exact image
# was reviewed. Images must carry an explicit version tag; `latest`, untagged and
# `${VAR}`-interpolated references are refused.
set -euo pipefail

mode=pin
if [[ "${1:-}" == "--check" ]]; then
  mode=check
  shift
fi
if [[ $# -eq 0 ]]; then
  echo "no Compose files given; nothing to $mode"
  exit 0
fi
if [[ "$mode" == pin ]] && ! docker buildx imagetools inspect --help >/dev/null 2>&1; then
  echo "docker buildx is required to resolve digests" >&2
  exit 2
fi

quote="[\"']"
image_re="^([[:space:]]*-?[[:space:]]*image:[[:space:]]*)${quote}?([^\"'[:space:]#]+)${quote}?(.*)$"
digest_re='^sha256:[0-9a-f]{64}$'
status=0

resolve() {
  docker buildx imagetools inspect "$1" --format '{{json .Manifest}}' | jq -r '.digest'
}

for file in "$@"; do
  out="$(mktemp)"
  lineno=0
  while IFS= read -r line || [[ -n "$line" ]]; do
    lineno=$((lineno + 1))
    if [[ "$line" =~ $image_re ]]; then
      prefix="${BASH_REMATCH[1]}"
      ref="${BASH_REMATCH[2]}"
      rest="${BASH_REMATCH[3]}"
      name_tag="${ref%@*}"
      where="$file:$lineno"
      if [[ "$ref" == *'$'* ]]; then
        echo "REFUSED $where: interpolated image $ref cannot be reviewed or pinned" >&2
        status=1
      elif [[ "${name_tag##*/}" != *:* || "$name_tag" == *:latest ]]; then
        echo "REFUSED $where: $ref needs an explicit version tag" >&2
        status=1
      elif [[ "$mode" == check ]]; then
        if [[ "$ref" != *@sha256:* ]]; then
          echo "UNPINNED $where: $ref" >&2
          status=1
        fi
      else
        digest="$(resolve "$name_tag" 2>/dev/null || true)"
        if [[ ! "$digest" =~ $digest_re ]]; then
          echo "FAILED $where: could not resolve $name_tag" >&2
          status=1
        else
          line="${prefix}${name_tag}@${digest}${rest}"
          echo "PINNED $where: $name_tag@$digest"
        fi
      fi
    fi
    printf '%s\n' "$line" >>"$out"
  done <"$file"
  if [[ "$mode" == pin ]]; then
    cat "$out" >"$file"
  fi
  rm -f "$out"
done

exit "$status"
