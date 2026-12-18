# Adapters overview

This is a short map of the five adapters the control plane defines, and the boundary they all
share. The full contract for each — types, schemas, failure codes, versioning rules — is
`docs/adapter-contracts.md`; this page does not repeat it.

## The event schema

Every adapter, real or fake, turns what it reads into zero or more `knitweb.control.event/v1`
events (`schemas/control-event.v1.schema.json`), built by `observe()` in `src/adapters/contract.ts`.
Every event carries:

- **source** — `source.system`: which adapter produced it (`agent`, `molgang`, `numerai`,
  `knowledge`, `pulse`).
- **subject** — `subject.kind` and `subject.id`: what the event is about (a task, an engine
  version, a model/round, a knowledge record's CID, a Pulse node or actor).
- **idempotency** — `idempotency_key`: deterministic from the upstream state, not from wall-clock
  time, so the same fact read twice yields the same key and the outbox (`src/outbox.ts`) stores it
  once.
- **provenance** — `provenance`: at least the adapter's own `base_uri` (where it read from), plus,
  where the source gives one, a commit SHA, a report URI, or a CID.

An adapter call never throws. A failure becomes a single `adapter.health.updated` event instead,
with `payload.status` set to `blocked` or `waiting_for_evidence` — the same two names the backlog
views (`docs/backlog/`, issue #9) use — and `payload.code` set to the `AdapterError` code that
produced it. Upstream exception text is never copied into the event, because it can carry hosts or
credentials.

## The five adapters

| Adapter | Reads | Where that's really exposed | Event types |
|---|---|---|---|
| Agent (ClaudeClaw/Paperclip) | A task's status and result | the agent runner's own submit/status/result interface (`src/adapters/agent.ts`) | `agent.task.updated` |
| Molgang | Published engine manifests | a Molgang release manifest/artifacts, never Molgang's source tree (`src/adapters/molgang.ts`) | `molgang.manifest.updated` |
| Numerai | A model's submission status and scored-round metrics | the model's submission/report interface, never a live service in tests (`src/adapters/numerai.ts`) | `numerai.submission.updated`, `numerai.metrics.updated` |
| Knowledge (Alexander) | Content-addressed Fact/Source/Method/Attestation/Link records | the knowledge store's query/assert interface, addressed by CIDv1 (`src/adapters/knowledge.ts`) | `knowledge.record.observed` |
| Pulse (covers Pulse, Lens and Monitor) | A node's liveness, an actor's PLS balance, and a Lens interpretation result | a Knitweb/pulse node's **App gateway**: `GET /`, `GET /balance`, `POST /interpret` — documented in Knitweb/pulse `docs/API.md` and `spec/openapi/pulse-node-v1.yaml` (`src/adapters/pulse.ts`) | `pulse.node.updated`, `pulse.balance.updated`, `pulse.interpretation.recorded` |

### Why "Pulse" covers Lens and Monitor too

Pulse/Lens/Monitor are three separate repositories (`Knitweb/pulse`, the archived `Knitweb/lens`
— folded into `src/knitweb/lens` of Pulse — and `Knitweb/monitor`), but they share one real,
public, versioned interface: the Pulse node's App gateway.

- **Pulse** — `GET /` (`GatewayHealth`) and `GET /balance` (`GatewayActor`) are the node's own
  liveness and ledger state.
- **Lens** — `POST /interpret` is the node's documented delegation seam for an external
  interpreter (`docs/LENS_INTERPRET_ENDPOINT.md`): read-only, deterministic, and it answers `501`
  when no Lens is registered and `502` when a registered Lens raises.
- **Monitor** — `knitweb-monitor`'s "Nodes" panel polls exactly these two gateway routes for PLS
  balance and daemon liveness (its own README, "What it shows"); Monitor has no separate committed
  status API of its own to read.

So one adapter module, reading one documented gateway, is the real interface behind all three
names — not three separate half-real adapters. Monitor's own package
(`Knitweb/monitor src/knitweb_monitor/`, two files) carries no separate status API of its own to
read; its README says it polls node liveness and balance directly. This mapping from the issue's
system names to one real public artifact is written out here rather than left implicit in the
code.

### How real this adapter is, plainly

Like the four adapters this issue already shipped (agent, Molgang, Numerai, knowledge — PR #30),
Pulse is a typed contract, a JSON Schema, an in-memory fake, and a contract test suite — not a
live HTTP client wired into the running service. Within that, two things are true and worth
separating:

- **The wire shapes are not invented.** `NodeHealth`, `ActorBalance` and `Interpretation` carry
  exactly the fields of `GatewayHealth`, `GatewayActor` and `GatewayInterpret` in Knitweb/pulse's
  own committed, versioned OpenAPI document (`spec/openapi/pulse-node-v1.yaml`), including the
  `501`/`502` failure contract documented in `docs/LENS_INTERPRET_ENDPOINT.md`.
- **The parsing is exercised against a recorded real body, not only against this adapter's own
  output.** `parseGatewayHealth`/`parseGatewayActor`/`parseGatewayInterpret` accept an untyped
  JSON value — what a real HTTP response body is — and `src/test/fixtures/pulse-gateway.json`
  holds the gateway's own `GatewayHealth` example and its three documented `/interpret` response
  bodies (`200`, `501`, `502`), copied from `docs/LENS_INTERPRET_ENDPOINT.md` at the commit named
  in the fixture. `src/test/pulse-gateway-fixture.test.ts` runs the parsers against those bodies.
  The one exception: `GatewayActor` (the `/balance` response) has no literal example in Pulse's
  docs, only field types in the OpenAPI schema, so its sample in `schemas/examples/pulse.v1.json`
  and its use in the in-memory fake are schema-shaped illustrations, not a recorded response —
  this is noted in the fixture file itself, not left implicit.

No adapter here calls a live network address in CI, and none is wired into `src/app.ts`.

## The boundary: read-only, pull-based, no cross-repo credential reach-through

- **Read-only.** None of the five adapters writes to another system. The two write-shaped
  interfaces that exist (`AgentRunner.submit`, `KnowledgeStore.assert`) are separate TypeScript
  interfaces from the read interfaces the adapters actually use, and the control plane service
  does not call either in this version.
- **Pull-based, over a public interface.** Each adapter reads a system's own published boundary —
  an HTTP endpoint, a release manifest, an export — never that system's source tree, database, or
  private modules. Pulse's contract is scoped to the node's OpenAPI-specified gateway routes only;
  nothing in `src/knitweb/p2p`, `src/knitweb/ledger`, or any other internal module of
  Knitweb/pulse is part of it.
- **No credential reach-through.** An adapter holds no other repository's secrets. A gateway token,
  where one is configured, is the adapter's own credential for calling a public endpoint it is
  allowed to call — it is never a database password, a service account key, or another system's
  admin credential forwarded on its behalf.
- **Enforced, not just documented.** `src/test/adapter-schemas.test.ts` asserts that every module
  in `src/adapters/` imports nothing beyond `node:crypto`, the other adapter modules, and
  `../types.js` — no `fetch`, no `process.env`, no dynamic `import`/`require`. A real adapter that
  needs network access changes that test on purpose, in the same pull request that adds the
  network call, so the boundary is a deliberate, reviewable change rather than a silent one.

## Status

As with the other four contracts, Pulse ships here as a typed contract, a JSON Schema, an
in-memory fake (`InMemoryPulse`), and a contract test suite (`runPulseContract`) that a real
adapter must also pass — not a live client. No adapter is wired into the running service yet
(`src/app.ts` does not call any of them).
