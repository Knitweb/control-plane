# Deployment hardening baseline

Baseline for any Compose or deployment file that runs the control plane or the Paperclip
data services (Neo4j, Kafka, ZooKeeper, Redis) outside a single developer machine. It
answers the acceptance criteria of #14.

## Status

- `compose.yaml` and `Dockerfile` deploy the control plane itself with the defaults in
  section 6. CI builds and starts that stack, then runs the checks below against it.
- `custom-paperclip/docker-compose.yml` now holds the promoted Paperclip data services
  (Neo4j, Kafka, Redis). Neither the file named in #14 nor the `custom-paperclip` commit
  `f6a93e8` it reported exists in any repository or local checkout we could reach, so this
  is a fresh file meeting sections 1-5, not a copy of that one. CI builds and starts it in
  the `paperclip-compose` job and runs the paired checks in section 5 against it.
- Kafka in that file runs in KRaft mode: there is no ZooKeeper service to harden, so the
  ZooKeeper row in section 4 is retained only for reference, in case a deployment elsewhere
  still runs it. Apache Kafka 4.0 dropped ZooKeeper support, matching the preference this
  section already stated.
- The Kafka and Redis authentication in that file is the local, single-host profile from
  section 4 (SASL/PLAIN over `SASL_PLAINTEXT`, `requirepass`): no unauthenticated listener,
  but no TLS and no SASL/SCRAM-SHA-512. Section 4 remains the requirement for any link that
  leaves a single host; wiring it is out of scope for the promotion itself.

## 1. Pinned images

Every `image:` carries an explicit version tag and an immutable digest:

```yaml
image: neo4j:<version>@sha256:<digest>
```

```bash
scripts/pin-image-digests.sh deploy/compose.yaml          # resolve and rewrite the pins
scripts/pin-image-digests.sh --check deploy/compose.yaml  # fail on any unpinned image
```

The script resolves the tag's current multi-platform index digest with
`docker buildx imagetools inspect`. It refuses `latest`, untagged and `${VAR}` image
references. CI runs `--check` on every tracked `*compose*.yml` or `*compose*.yaml` file, so an
unpinned image cannot be merged. Review the image before committing its pin, and re-pin
on purpose: a new pin is a new review.

## 2. Neo4j authentication

- `NEO4J_AUTH` is never `none` and never the default `neo4j/neo4j`. Set it from a
  secret: `NEO4J_AUTH: neo4j/${NEO4J_PASSWORD:?set NEO4J_PASSWORD}`. The `:?` form
  makes Compose refuse to start when the secret is missing.
- Applications use their own non-admin database user. The `neo4j` admin password is
  for operators only.

## 3. Networks and ports

- Data services join only an internal network (`internal: true`), which has no route
  off the host. Only the service that must be reached from outside joins an edge
  network.
- The base Compose file publishes no data-service ports. Local development ports live in
  a separate override file and bind to loopback only (`127.0.0.1:7687:7687`), never
  `0.0.0.0`.
- The control plane stays bound to `127.0.0.1` until it sits behind an authenticated TLS
  edge (see `SECURITY.md`).

Template (placeholder tags, not a deployable file):

```yaml
services:
  neo4j:
    image: neo4j:<version>@sha256:<digest>
    environment:
      NEO4J_AUTH: neo4j/${NEO4J_PASSWORD:?set NEO4J_PASSWORD}
    networks: [data]
  redis:
    image: redis:<version>@sha256:<digest>
    command: ["redis-server", "/usr/local/etc/redis/redis.conf"]  # ACL file, see section 4
    networks: [data]
  app:
    networks: [data, edge]
networks:
  data:
    internal: true
  edge: {}
```

## 4. Kafka, ZooKeeper and Redis authentication and TLS

A link needs TLS as soon as it leaves one host's internal Compose network. Authentication
is required on every link, also on the internal network.

| Service | Authentication | TLS |
|---|---|---|
| Kafka | SASL/SCRAM-SHA-512 on every listener, inter-broker included. No `PLAINTEXT` listener. ACLs on, with `allow.everyone.if.no.acl.found=false` and an explicit `super.users`. One SCRAM user per client. | `SASL_SSL` for any listener reached from another host. `SASL_PLAINTEXT` only on the internal network of a single host. |
| ZooKeeper | Prefer KRaft and remove ZooKeeper; Apache Kafka 4.0 dropped ZooKeeper support. If it stays: SASL client auth enforced (`enforce.auth.enabled=true`, `enforce.auth.schemes=sasl`), `zookeeper.set.acl=true` on the brokers, and port 2181 never published. | `secureClientPort` with `ssl.clientAuth=need`, and `zookeeper.ssl.client.enable=true` on the brokers, for any link between hosts. |
| Redis | An ACL file with `user default off` and one user per application, limited to the commands and key patterns it needs (no `FLUSHALL`, `CONFIG`, `DEBUG`). `requirepass` alone is the minimum for local use only. `protected-mode yes`. | For links between hosts: `tls-port` with `port 0`, so there is no plaintext port, and `tls-auth-clients yes`. |

Credentials come from runtime secret storage (Compose secrets or the deployment's secret
store). They never go in Compose files, `.env` files committed to Git, images or issues.

## 5. Smoke check: unauthenticated access is rejected

Control plane, after every deployment:

```bash
npm ci && npm run build
npm run smoke -- https://<control-plane-edge> [<trusted-host-header>]
```

It first requires `GET /health` to return 200, so a wrong URL or an untrusted `Host`
cannot pass as a rejection. It then requires 401 for `/api/events` with no bearer and
with a wrong one, and 401 (or 429 once rate-limited) for a webhook with no signature or a
wrong one. It exits non-zero on any failure. `src/test/smoke.test.ts` runs it in CI against
a live server, against an open server it must fail on, and with an untrusted `Host`.

Data services, from inside the internal network (`docker compose exec <service> ...`).
Each command without credentials must fail, illustrated here and proved for real, paired
with the same command using a correct credential, by `custom-paperclip/scripts/smoke-paperclip.sh`:

| Service | Command without credentials | Expected |
|---|---|---|
| Neo4j | `cypher-shell -u neo4j -p '' 'RETURN 1'` (or any wrong password) | an authentication error |
| Redis | `redis-cli -h redis PING` | `NOAUTH` error |
| Kafka | `kafka-topics.sh --bootstrap-server kafka:9092 --list` without `--command-config` | fails: disconnected or authentication error, no topic list |
| ZooKeeper (if kept) | `zookeeper-shell zookeeper:2181 ls /` | authentication failure |

A probe that "fails" only because the service never started would be a false pass, so each
negative probe above is paired with the same command using the right credential, which must
succeed. The `paperclip-compose` CI job starts `custom-paperclip/docker-compose.yml`,
waits for its healthchecks, then runs that script.

## 6. Control-plane Compose defaults

`compose.yaml` holds these defaults; `scripts/check-compose.sh` fails if one is dropped.

| Default | How |
|---|---|
| Loopback only | Published on `127.0.0.1:8787`. Set `CONTROL_PLANE_BIND_ADDRESS` only when an authenticated TLS edge sits in front. |
| No default secrets | `${GITHUB_WEBHOOK_SECRET:?}` and `${CONTROL_PLANE_ADMIN_TOKEN:?}`: Compose refuses to start while either is unset or empty. `.env.example` leaves both empty, so an unfilled copy fails too. `dist/server.js` refuses to start without them as well. |
| Pinned base | `Dockerfile` `FROM` lines carry version tag and digest. The built service has no `image:` line. |
| Least privilege | Runs as `node` (not root), `read_only: true` root filesystem, `/tmp` as a small `noexec` tmpfs, the outbox on a named volume, `no-new-privileges`, `cap_drop: [ALL]`. |
| Bounded | `cpus: 0.50`, `memory: 256M`, `pids: 64`. Raise them on purpose. |
| Healthcheck | `GET /health` on `127.0.0.1` inside the container; keep `127.0.0.1` in `CONTROL_PLANE_TRUSTED_HOSTS`. |

```bash
cp .env.example .env                       # fill both secrets: openssl rand -hex 32
scripts/check-compose.sh                   # static checks, no Docker daemon needed
docker compose up --detach --build --wait
npm run smoke -- http://127.0.0.1:8787     # unauthenticated access is rejected
scripts/check-compose.sh --running         # non-root, read-only root, outbox writable
```
