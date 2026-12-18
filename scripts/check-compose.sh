#!/usr/bin/env bash
# Checks the hardened defaults of compose.yaml (docs/deployment-hardening.md).
#
#   scripts/check-compose.sh            static: Compose refuses missing secrets, and the rendered
#                                       config keeps every hardening default
#   scripts/check-compose.sh --running  also checks the started stack: unprivileged user,
#                                       read-only root, and a writable outbox. Needs the stack
#                                       up and both secrets in the environment.
#
# Needs docker compose and jq. Static mode needs no Docker daemon.
set -euo pipefail
cd "$(dirname "$0")/.."

status=0
pass() { echo "PASS $1"; }
fail() { echo "FAIL $1" >&2; status=1; }

# 1. Missing or empty secrets: Compose must refuse, naming the secret (not fail for another
#    reason). --env-file /dev/null ignores a local .env.
refuses() {
  local name="$1" missing="$2"
  shift 2
  local errors
  if errors="$("$@" docker compose "${compose_env[@]}" config --quiet 2>&1)"; then
    fail "compose config accepts $name"
  elif grep -Eq "required variable ($missing) is missing" <<<"$errors"; then
    pass "compose config refuses $name"
  else
    fail "compose config fails for another reason with $name: $errors"
  fi
}
compose_env=(--env-file /dev/null)
refuses "an empty GITHUB_WEBHOOK_SECRET" GITHUB_WEBHOOK_SECRET \
  env GITHUB_WEBHOOK_SECRET= CONTROL_PLANE_ADMIN_TOKEN=x
refuses "an empty CONTROL_PLANE_ADMIN_TOKEN" CONTROL_PLANE_ADMIN_TOKEN \
  env GITHUB_WEBHOOK_SECRET=x CONTROL_PLANE_ADMIN_TOKEN=
compose_env=(--env-file .env.example)
refuses "an unfilled copy of .env.example" "GITHUB_WEBHOOK_SECRET|CONTROL_PLANE_ADMIN_TOKEN" \
  env -u GITHUB_WEBHOOK_SECRET -u CONTROL_PLANE_ADMIN_TOKEN

# 2. Rendered config with throwaway values and no local .env, so the defaults are what is checked.
config="$(GITHUB_WEBHOOK_SECRET=x CONTROL_PLANE_ADMIN_TOKEN=x \
  docker compose --env-file /dev/null config --format json)"

check() {
  local name="$1" filter="$2"
  if jq -e "$filter" >/dev/null <<<"$config"; then pass "$name"; else fail "$name"; fi
}

check "every published port binds to 127.0.0.1 by default" \
  '[.services[] | .ports[]? | .host_ip == "127.0.0.1"] | all'
check "every service has a read-only root filesystem" '[.services[] | .read_only == true] | all'
check "every service sets no-new-privileges" \
  '[.services[] | (.security_opt // []) | index("no-new-privileges:true") != null] | all'
check "every service drops all capabilities" '[.services[] | (.cap_drop // []) | index("ALL") != null] | all'
check "every service runs as a non-root user" \
  '[.services[] | (.user // "") | . != "" and (test("^(root|0)(:|$)") | not)] | all'
check "every service has memory, CPU and PID limits" \
  '[.services[] | .deploy.resources.limits.memory != null and .deploy.resources.limits.cpus != null and .deploy.resources.limits.pids != null] | all'
check "every service has a healthcheck" '[.services[] | .healthcheck.test != null] | all'
check "every image is pinned by digest (built services excepted)" \
  '[.services[] | select(.image != null and .build == null) | .image | test("@sha256:[0-9a-f]{64}$")] | all'

if grep -Eq '^FROM ' Dockerfile && ! grep -E '^FROM ' Dockerfile | grep -Ev '@sha256:[0-9a-f]{64}( |$)' >/dev/null; then
  pass "every Dockerfile FROM is pinned by digest"
else
  fail "every Dockerfile FROM is pinned by digest"
fi

# 3. The started stack.
if [[ "${1:-}" == "--running" ]]; then
  : "${GITHUB_WEBHOOK_SECRET:?set GITHUB_WEBHOOK_SECRET}" "${CONTROL_PLANE_ADMIN_TOKEN:?set CONTROL_PLANE_ADMIN_TOKEN}"
  base="http://127.0.0.1:${CONTROL_PLANE_PUBLISH_PORT:-8787}"

  uid="$(docker compose exec -T control-plane id -u)"
  if [[ "$uid" != 0 ]]; then pass "process runs as uid $uid"; else fail "process runs as root"; fi

  # /home/node belongs to the process user, so only a read-only root can refuse this write.
  if probe="$(docker compose exec -T control-plane sh -c 'echo x > /home/node/probe' 2>&1)"; then
    fail "root filesystem is writable"
  elif grep -q 'Read-only file system' <<<"$probe"; then
    pass "root filesystem is read-only"
  else
    fail "write probe failed for another reason: $probe"
  fi

  # A signed delivery must reach the outbox on the volume.
  body='{"zen":"compose check","hook_id":1}'
  signature="sha256=$(printf '%s' "$body" | openssl dgst -sha256 -hmac "$GITHUB_WEBHOOK_SECRET" | awk '{print $NF}')"
  code="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$base/webhooks/github" \
    -H 'Content-Type: application/json' -H 'X-GitHub-Event: ping' \
    -H "X-GitHub-Delivery: compose-check-$(date +%s)" -H "X-Hub-Signature-256: $signature" \
    --data-binary "$body")"
  if [[ "$code" == 202 ]]; then pass "signed delivery accepted (202)"; else fail "signed delivery answered $code"; fi

  events="$(curl -s -H "Authorization: Bearer $CONTROL_PLANE_ADMIN_TOKEN" "$base/api/events" | jq '.events | length')"
  if [[ "$events" -ge 1 ]]; then pass "outbox on the volume holds $events event(s)"; else fail "outbox is empty"; fi
fi

exit "$status"
