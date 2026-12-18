# Security

## Current controls

- Verify every GitHub webhook using `X-Hub-Signature-256` before parsing or storing it.
- Require an allowlisted `Host` (ports are ignored on both the header and the allowlist entries) and a bounded delivery identifier.
- Rate-limit only unauthenticated webhook traffic: requests that fail signature verification or are rejected before authentication (oversized bodies) count against a per-source budget of `CONTROL_PLANE_WEBHOOK_RATE_LIMIT` per minute and receive `429` once it is spent. Correctly signed deliveries are never rate-limited, so junk traffic cannot make the service drop a GitHub delivery.
- The per-source key is the socket peer address. Only when that peer is listed in `CONTROL_PLANE_TRUSTED_PROXIES` is `X-Forwarded-For` used, taking the nearest hop that is not itself a trusted proxy; client-supplied hops further left are ignored. Behind the TLS edge, list the edge's address there, or every request shares the edge's budget.
- Deliveries are idempotent on `X-GitHub-Delivery`. A repeated delivery id is answered `200` with `status: "duplicate"`, the id of the event stored first and a replay count, and the replay is appended to the outbox as a `knitweb.control.replay/v1` record so the count survives restarts. Only correctly signed deliveries reach the outbox, so unsigned traffic cannot grow it.
- Signed webhook payloads must be JSON objects with a valid `X-GitHub-Event` name; anything else is rejected with `400` and not stored.
- An invalid `CONTROL_PLANE_WEBHOOK_RATE_LIMIT` falls back to the default (60) with a startup warning instead of disabling the limit.
- Keep webhook secrets and admin tokens in runtime secret storage, never in GitHub Issues, logs, or source files.
- Keep the service bound to localhost until it is placed behind an authenticated TLS edge.
- Keep the outbox outside the repository and restrict it to owner read/write permissions.
- Treat all webhook payloads and adapter responses as untrusted data.
- Adapters read only a system's published interface, never another repository's source, database or private modules (`docs/adapter-contracts.md`).
  - The adapter modules import nothing beyond `node:crypto` and the event types; a test enforces this.
  - An adapter failure becomes a `blocked` or `waiting_for_evidence` event. Upstream exception text is not copied into it.
  - The two write operations (agent `submit`, knowledge `assert`) are separate interfaces that the service does not call.
- Do not add arbitrary outbound URL fetching or shell execution to adapters.
- The backlog generator (`npm run backlog`) is an operator CLI outside the service. It calls only `https://api.github.com/graphql`, with a token read from `GITHUB_TOKEN` or `GH_TOKEN` that is never logged or written out. Owner and repository names are validated before they reach a search query. Issue text is treated as untrusted: it is parsed for references but not stored, and titles are escaped in the Markdown view. Output goes to the Git-ignored `data/` directory by default and can contain titles from private repositories.
- Deployments follow `docs/deployment-hardening.md`: digest-pinned images (enforced in CI for tracked Compose files), data services on internal networks, and no unauthenticated data-service access. `npm run smoke` proves that a deployed control plane rejects unauthenticated requests.

## Security backlog

- Replace the local bearer token with GitHub App installation authentication and short-lived operator sessions.
- Add deployment-edge replay-window checks. The outbox already records each delivery and every replay of it with its receipt time, but a captured signed body can still be resent under a new delivery id. GitHub signs no timestamp, and a legitimate redelivery carries its original payload, so a window in the service itself would drop real deliveries; it belongs at the edge.
- Replace the in-process rate limiter with edge-backed limits for multi-instance deployments.
- Validate each adapter response against its contract schema at runtime before a real adapter is wired into the service. The schemas in `schemas/adapters/` are closed (unknown fields are rejected) and are enforced in the contract tests. Ajv is a dev dependency only, so runtime validation needs a reviewed runtime dependency or generated validators.
- CI already runs CodeQL, `npm audit --audit-level=high` and Dependabot (npm, Actions, Docker), and pins every workflow action to a commit SHA. Still open: secret scanning and Dependabot alerts (repository settings, owner action) and signed release provenance (there are no releases yet).
- Every route must be declared with its authentication in `src/test/routes.test.ts`, which also proves that only `GET /health` answers without credentials. A future state-changing endpoint needs its own authorization test next to that declaration.
- `custom-paperclip/docker-compose.yml` promotes the Paperclip data services (Neo4j, Kafka, Redis) into a reviewed deployment configuration meeting `docs/deployment-hardening.md`, with pinned digests and a data-service smoke check run in the `paperclip-compose` CI job (#14), alongside the control plane's own `compose.yaml`. Open: wiring the non-local TLS and SASL/SCRAM-SHA-512 requirement that section 4 documents; the promoted file only covers the local, single-host profile.
