# Knitweb Control Plane

Secure, event-driven control plane for the active febuz and Knitweb repository cluster.

## First vertical slice

GitHub webhook → HMAC verification → normalized `knitweb.control.event/v1` event → durable JSONL outbox → authenticated event query.

Normalized GitHub events carry `repo#number`, actor, state, labels, the head commit SHA (pull requests and workflow runs) and Projects v2 item fields. `occurred_at` is the event's own time from the payload (`occurred_at_source: "payload"`); when GitHub sends no usable timestamp it is the receipt time, flagged `occurred_at_source: "receipt"`. `received_at` is always the receipt time.

The service is intentionally read-only toward product repositories in v0.1. It does not execute shell commands, fetch arbitrary URLs, expose secrets, or mutate GitHub state.

## Run

```bash
npm install
npm test
GITHUB_WEBHOOK_SECRET='local-secret' CONTROL_PLANE_ADMIN_TOKEN='local-admin-token' npm start
```

The health endpoint is `GET /health`. Authenticated event inspection uses `Authorization: Bearer <CONTROL_PLANE_ADMIN_TOKEN>` at `GET /api/events`.

With Docker, `compose.yaml` runs the same service hardened: loopback-only, no default secrets, non-root, read-only root filesystem, resource limits and a healthcheck. Copy `.env.example` to `.env`, fill in both secrets, then `docker compose up --detach --build --wait`.

After a deployment, `npm run smoke -- <base-url> [host-header]` checks that the running service rejects unauthenticated access. See `docs/deployment-hardening.md` for the deployment baseline: digest-pinned images, internal networks, and authentication and TLS for the data services.

## Backlog mappings

`mappings/` holds machine-readable maps of legacy backlogs to their current state. `mappings/numerai_signal-legacy.json` maps `febuz/numerai_signal` issues 1-18 (#12); `scripts/verify-backlog-mapping.sh` compares a mapping with the live GitHub issue states.

## Security baseline

- GitHub webhook signatures are verified with HMAC-SHA256 and constant-time comparison.
- Webhook bodies are capped at 1 MiB and must be JSON.
- Webhooks require a trusted `Host` and a bounded GitHub delivery id; unauthenticated webhook requests are rate-limited per source, signed deliveries never are.
- Event inspection requires a bearer token and bounded pagination.
- Responses disable caching, framing, MIME sniffing, and referrer leakage.
- Outbox files are created with owner-only permissions and are excluded from Git.
- Errors return generic responses without stack traces or secret material.

See `SECURITY.md` for the control-plane threat model and deferred hardening work.
