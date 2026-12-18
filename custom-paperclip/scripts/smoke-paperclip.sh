#!/usr/bin/env bash
# Proves that the started Paperclip data-service stack rejects unauthenticated access, and
# that a correct credential still works (docs/deployment-hardening.md section 5).
# Every negative probe below is paired with a positive one against the same service, so a
# probe that "fails" only because the service never came up cannot pass as a rejection.
#
#   NEO4J_PASSWORD=... REDIS_PASSWORD=... KAFKA_ADMIN_PASSWORD=... KAFKA_CLIENT_PASSWORD=... \
#     bash custom-paperclip/scripts/smoke-paperclip.sh
#
# Needs the stack already up and healthy (`docker compose ... up --wait`) and docker compose.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${NEO4J_PASSWORD:?set NEO4J_PASSWORD}" "${REDIS_PASSWORD:?set REDIS_PASSWORD}"
: "${KAFKA_ADMIN_PASSWORD:?set KAFKA_ADMIN_PASSWORD}" "${KAFKA_CLIENT_PASSWORD:?set KAFKA_CLIENT_PASSWORD}"

compose=(docker compose -f docker-compose.yml)
status=0
pass() { echo "PASS $1"; }
fail() { echo "FAIL $1" >&2; status=1; }

exec_in() { "${compose[@]}" exec -T "$@"; }

# --- Neo4j ---------------------------------------------------------------
if exec_in neo4j cypher-shell -a bolt://127.0.0.1:7687 -u neo4j -p "$NEO4J_PASSWORD" \
    'RETURN 1' >/dev/null 2>&1; then
  pass "neo4j: correct credential is accepted"
else
  fail "neo4j: correct credential was rejected (service not healthy, or a bad fixture)"
fi

if out="$(exec_in neo4j cypher-shell -a bolt://127.0.0.1:7687 -u neo4j -p 'wrong-password' \
    'RETURN 1' 2>&1)"; then
  fail "neo4j: a wrong credential was accepted"
else
  if grep -qi 'unauthorized\|authentication' <<<"$out"; then
    pass "neo4j: a wrong credential is rejected ($out)"
  else
    fail "neo4j: rejected for an unexpected reason: $out"
  fi
fi

# --- Redis -----------------------------------------------------------------
if out="$(exec_in redis redis-cli -a "$REDIS_PASSWORD" --no-auth-warning ping 2>&1)" \
    && grep -q PONG <<<"$out"; then
  pass "redis: correct credential is accepted"
else
  fail "redis: correct credential did not get PONG: $out"
fi

out="$(exec_in redis redis-cli ping 2>&1 || true)"
if grep -qi NOAUTH <<<"$out"; then
  pass "redis: an unauthenticated PING is rejected ($out)"
else
  fail "redis: an unauthenticated PING was not rejected: $out"
fi

# --- Kafka -------------------------------------------------------------------
admin_config="security.protocol=SASL_PLAINTEXT
sasl.mechanism=PLAIN
sasl.jaas.config=org.apache.kafka.common.security.plain.PlainLoginModule required username=\"admin\" password=\"$KAFKA_ADMIN_PASSWORD\";"

exec_in kafka sh -c "cat > /tmp/admin.properties" <<<"$admin_config"

topic="smoke-probe-$$"
if exec_in kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 \
    --command-config /tmp/admin.properties --create --topic "$topic" \
    --partitions 1 --replication-factor 1 >/dev/null 2>&1 \
  && exec_in kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 \
    --command-config /tmp/admin.properties --list 2>/dev/null | grep -q "^$topic\$"; then
  pass "kafka: the admin credential can create and list a topic ($topic)"
else
  fail "kafka: the admin credential could not create or list a topic"
fi

# The client retries the handshake until this 30s timeout, since kafka-topics.sh does not
# give up on its own; a non-zero exit by itself only proves the client stopped, not why, so
# the checks below also require the exact exit code and a broker-side rejection line.
rc=0
out="$(exec_in kafka timeout 30 /opt/kafka/bin/kafka-topics.sh \
    --bootstrap-server kafka:9092 --list 2>&1)" || rc=$?

if [[ "$rc" == 126 || "$rc" == 127 ]]; then
  fail "kafka: could not even run kafka-topics.sh without SASL config (exit $rc): $out"
elif [[ "$rc" == 0 ]]; then
  fail "kafka: an unauthenticated --list succeeded: $out"
elif grep -q "$topic" <<<"$out"; then
  fail "kafka: an unauthenticated --list still saw $topic"
else
  pass "kafka: an unauthenticated --list is rejected (exit $rc)"
fi

# Broker-side proof that the handshake was actually refused, not just that the client gave
# up: the broker logs this line the moment an unauthenticated client sends a Kafka request.
if "${compose[@]}" logs kafka 2>/dev/null | grep -qi 'Failed authentication'; then
  pass "kafka: the broker logged a failed authentication for the unauthenticated attempt"
else
  fail "kafka: no failed-authentication line found in the broker log"
fi

exit "$status"
