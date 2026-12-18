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

## Backlog and dependency views

`npm run backlog` collects the open issues and pull requests of the configured owners and repositories through GitHub's GraphQL search, and writes `backlog.json` and `backlog.md` to `data/backlog/` (or `--out DIR`). It is an operator CLI and is not part of the service.

```bash
npm run build
GITHUB_TOKEN=<read-only token> npm run backlog -- --owner <org> --repo <owner/name>
# or: BACKLOG_OWNERS=<org,org> BACKLOG_REPOS=<owner/name,...> npm run backlog
```

- The token comes from `GITHUB_TOKEN` or `GH_TOKEN`. Nothing about scope is hardcoded.
- Items are grouped by repository, by label prefix (`priority`, `area`, `epic`, and any other `prefix:value`), by epic (`epic:*` label or `Part of` target) and by status.
- Dependency edges come from issue and pull request text: `Part of`, `Fixes`/`Closes`/`Resolves`, `Depends on`, `Blocked by`, `Blocks` and `Refs`. They take `#N`, `owner/repo#N` or a GitHub issue or pull request URL, and accept several references in one phrase. References in code, quotes and HTML comments are ignored.
- Each edge records whether its target is `open` (in the backlog), `closed_or_missing` (its repository is in scope but the target is not open) or `out_of_scope`. Only open targets block.
- Every item keeps its own GitHub number and shows owner (assignees), priority, dependencies, acceptance criteria (checked/total) and evidence. Active issues missing an owner, a priority or acceptance criteria are listed under Gaps.

| View | Rule |
|---|---|
| Now | open, `priority:P0`, not blocked, not a draft |
| Blocked | `status:blocked` label, or a `Depends on` / `Blocked by` reference to an item that is still open |
| Waiting for Evidence | evidence required (`evidence:required` on the item, or on an issue a pull request links to), a non-draft pull request is up, and none of them has an `Evidence` section; not blocked |
| Security | label `area:security`, `kind:security` or `security` |
| Ready for Release | non-draft pull request, not blocked, checks green, no changes requested or review pending, no merge conflict, evidence supplied when required |

`docs/examples/backlog/` holds the output for the synthetic fixture `src/test/fixtures/backlog-search.json`. A test regenerates it and fails when it is stale; refresh it with `npm run backlog:sample`. Tests never call GitHub.

## Adapter contracts

`docs/adapter-contracts.md` defines the contracts for the agent runner, Molgang (read-only), Numerai (read-only) and knowledge systems.

- **Contents.** Each contract has:
  - TypeScript types in `src/adapters/`;
  - a JSON Schema with a versioned id (`knitweb.control.adapter.<name>/v1`) in `schemas/adapters/`;
  - an in-memory fake;
  - a contract test suite in `src/test/contracts/` that a real adapter must also pass.
- **Events.** `observe` turns adapter responses into `knitweb.control.event/v1` events. It turns adapter failures into `adapter.health.updated` events whose status is `blocked` or `waiting_for_evidence`.
- **Knowledge records.** These are addressed by CIDv1 (dag-cbor, sha2-256).
- **Checking samples.** `npm run contracts:check` validates the sample payloads in `schemas/examples/`.
- **Not wired yet.** The service does not call any adapter yet.

## Security baseline

- GitHub webhook signatures are verified with HMAC-SHA256 and constant-time comparison.
- Webhook bodies are capped at 1 MiB and must be JSON.
- Webhooks require a trusted `Host` and a bounded GitHub delivery id; unauthenticated webhook requests are rate-limited per source, signed deliveries never are.
- Event inspection requires a bearer token and bounded pagination.
- Responses disable caching, framing, MIME sniffing, and referrer leakage.
- Outbox files are created with owner-only permissions and are excluded from Git.
- Errors return generic responses without stack traces or secret material.

See `SECURITY.md` for the control-plane threat model and deferred hardening work.
