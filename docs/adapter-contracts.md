# Adapter contracts

The control plane reads five kinds of external systems through adapters. This page lists the
contracts those adapters implement and the rules for changing them.

Status: this page covers contracts, in-memory fakes and contract tests. There is no real adapter yet, and the service does not call any adapter.

## Contracts

| Contract | Schema id (`schema` field) | JSON Schema | Types and fake | Messages | Access |
|---|---|---|---|---|---|
| Agent runner | `knitweb.control.adapter.agent/v1` | `schemas/adapters/agent.v1.schema.json` | `src/adapters/agent.ts` (`InMemoryAgentRunner`) | `task_submission`, `task_receipt`, `task_status`, `task_result` | read: `status`, `result`; write: `submit` |
| Molgang | `knitweb.control.adapter.molgang/v1` | `schemas/adapters/molgang.v1.schema.json` | `src/adapters/molgang.ts` (`InMemoryMolgang`) | `engine_manifest`, `engine_manifest_list` | read-only |
| Numerai | `knitweb.control.adapter.numerai/v1` | `schemas/adapters/numerai.v1.schema.json` | `src/adapters/numerai.ts` (`InMemoryNumerai`) | `submission_status`, `model_metrics` | read-only |
| Knowledge | `knitweb.control.adapter.knowledge/v1` | `schemas/adapters/knowledge.v1.schema.json` | `src/adapters/knowledge.ts` (`InMemoryKnowledge`) | `fact_query`, `fact_query_result`, `knowledge_entry`, `assert_request`, `assert_receipt` | read: `query`; write: `assert` |
| Pulse | `knitweb.control.adapter.pulse/v1` | `schemas/adapters/pulse.v1.schema.json` | `src/adapters/pulse.ts` (`InMemoryPulse`) | `node_health`, `actor_balance`, `interpretation` | read-only |

- **Envelope.** The events these adapters produce use the existing envelope, `knitweb.control.event/v1` (`schemas/control-event.v1.schema.json`). GitHub webhook events validate against that schema too.
- **Message format.** Every wire message carries `schema` (the versioned id) and `kind` (the message type).
- **Closed schemas.** The schemas are JSON Schema 2020-12 and are closed: an unknown field fails validation.
- **Samples.** Sample payloads live in `schemas/examples/`, one file per contract.

Each contract is written as a TypeScript reader interface (and, where there is one, a write interface), and those types match the schema. For example, `AgentRunnerReader` is the read interface and `AgentRunner` adds `submit`.

### Agent runner

- **Submitting.** `submit` takes a caller-chosen `idempotency_key`. Submitting the same key again returns the same task.
- **Status.** `status` returns `queued`, `running`, `succeeded`, `failed` or `cancelled`.
- **Result.** `result` throws `not_ready` while the task is queued or running.
  - A `succeeded` result must carry at least one `evidence` reference. Without one the adapter throws `evidence_missing`.
  - Artifacts carry a SHA-256.

### Molgang (read-only)

- **Scope.** The contract covers only what the control plane consumes from a published engine release:
  - the engine and its version;
  - `published` or `yanked`;
  - publication time;
  - source URI and commit;
  - artifact names with SHA-256 and size.
- **Where a real adapter reads.** It reads the published manifest or the release artifacts. It never reads Molgang's source tree, database or private modules.
- **No changes to Molgang.** Molgang's own development is not changed by this contract.

### Numerai (read-only)

- **Submission status.** `submissionStatus` reports a model's submission for a round: `missing`, `pending`, `validated`, `scored` or `failed`.
- **Metrics.** `modelMetrics` returns the metrics of a scored round, with the report they were read from (URI and SHA-256). It throws:
  - `not_ready` before the round is scored;
  - `evidence_missing` when the round is scored but its report is missing.

### Knowledge

- **Record classes.** Records belong to the five core classes:

  | Class | Fields |
  |---|---|
  | `Fact` | `subject`, `predicate`, `object`, `source`, optional `method` and `observed_at` |
  | `Source` | `uri`, optional `title`, `retrieved_at` and `sha256` |
  | `Method` | `name`, optional `version` and `uri` |
  | `Attestation` | `target`, `attester`, `signature` |
  | `Link` | `src`, `dst`, `rel`, integer `weight` |

  References between records are CIDs.
- **CIDs.** Every record is addressed by its CIDv1: codec dag-cbor, multihash sha2-256, base32 (`bafyrei…`, 59 characters).
  - `src/adapters/cid.ts` encodes records with deterministic CBOR: shortest-form integers, map keys sorted by encoded bytes, no floats.
  - A test pins its output to CIDs from the reference encoder in Knitweb/pulse.
- **Numbers are integers.** Canonical CBOR has no floats, so scale a measured value into an integer unit. For example, `boilingPointMilliKelvin: 373150`. A record with a float is rejected as `invalid_request`.
- **Query.** `query` filters on `class`, `cid`, and for facts on `subject` and `predicate`. It returns at most `limit` entries (1 to 100), sorted by CID, with `truncated` set when more matched.
- **Assert.** `assert` returns the record's CID, with `created: false` when the record was already known.

### Pulse (read-only)

- **Scope.** The contract covers only what the control plane consumes from a Knitweb/pulse node's App gateway, its one documented HTTP/JSON interface (Knitweb/pulse `docs/API.md`, `spec/openapi/pulse-node-v1.yaml`): liveness, an actor's PLS balance, and a Lens interpretation result.
  - This is also the data behind Pulse/Lens/Monitor as a whole: `GET /` and `GET /balance` are exactly what `knitweb-monitor`'s "Nodes" panel polls for liveness and PLS balance (Knitweb/monitor README), and `POST /interpret` is the Lens delegation seam (Knitweb/pulse `docs/LENS_INTERPRET_ENDPOINT.md`).
- **Node health.** `nodeHealth` reports the gateway's `GET /` (`GatewayHealth`: always `ok: true` while the gateway answers). Throws `unavailable` when the node cannot be reached.
- **Actor balance.** `actorBalance` reports the gateway's `GET /balance?id=` (`GatewayActor`: `id`, `address`, `pulses`). Throws `unauthorized` when the gateway's token is refused.
- **Interpretation.** `interpret` delegates a query to the node's Lens through `POST /interpret` (`GatewayInterpret`). It throws:
  - `not_ready` for the gateway's `501` (no Lens registered on the node yet);
  - `unavailable` for the gateway's `502` (the Lens raised; its own error text is never surfaced, matching the gateway's own contract).
- **Parsers, not just typed objects.** `parseGatewayHealth`, `parseGatewayActor` and `parseGatewayInterpret` in `src/adapters/pulse.ts` turn an untyped gateway JSON body into a contract message, or throw the mapping above. `InMemoryPulse` builds the gateway's own body shape and calls these same parsers, so a real, HTTP-backed adapter differs only in where the JSON body comes from (`fetch(...).then(r => r.json())`), not in how it is read. `src/test/pulse-gateway-fixture.test.ts` runs the parsers against `src/test/fixtures/pulse-gateway.json`, recorded from Knitweb/pulse's own `docs/LENS_INTERPRET_ENDPOINT.md` examples (commit noted in the fixture's `source` field) rather than built by this adapter.
- **No changes to Pulse, Lens or Monitor.** Their own development is not changed by this contract. The adapter never reads a node's daemon wire protocol, its ledger files, or Monitor's own source.

## Events

`observe(info, operation, subject, call, describe, { validate })` in `src/adapters/contract.ts` runs one adapter call and returns its events. It never throws.

On success, each wire message becomes one event per item. Every event has:

- `source.system`: the adapter system;
- a `subject`;
- a deterministic `idempotency_key`: the same upstream state seen twice gives the same key, so the outbox stores it once;
- `provenance`: the adapter's `base_uri`, plus the entries below.

| Message | Event type | Subject | Idempotency key | Extra provenance |
|---|---|---|---|---|
| `task_receipt`, `task_status` | `agent.task.updated` | `agent.task` / task id | `agent:<task>:<state>:<time>` | — |
| `task_result` | `agent.task.updated` | `agent.task` / task id | `agent:<task>:result:<state>:<completed_at>` | each `evidence` entry |
| `engine_manifest` (also each entry of a list) | `molgang.manifest.updated` | `molgang.engine` / `engine@version` | `molgang:<engine>@<version>:<status>:<commit>` | source URI and commit |
| `submission_status` | `numerai.submission.updated` | `numerai.model_round` / `model/round/N` | `numerai:<model>:<round>:submission:<state>:<updated_at>` | — |
| `model_metrics` | `numerai.metrics.updated` | `numerai.model_round` / `model/round/N` | `numerai:<model>:<round>:metrics:<report sha>` | the report URI and SHA-256 |
| `fact_query_result` (one event per entry), `assert_receipt` | `knowledge.record.observed` | `knowledge.<class>` / CID | `knowledge:<cid>` | `cid:<cid>`; for a fact, also its source |
| `node_health` | `pulse.node.updated` | `pulse.node` / node id | `pulse:<node>:health:<ok>:<app>` | — |
| `actor_balance` | `pulse.balance.updated` | `pulse.actor` / `node/actor` | `pulse:<node>:balance:<actor>:<address>:<pulses>` | — |
| `interpretation` | `pulse.interpretation.recorded` | `pulse.interpretation` / `node/query-hash` | `pulse:<node>:interpret:<query-hash>:<result-hash>` | — |

## Failures

An adapter signals failure by throwing `AdapterError(code)`. `observe` turns that into one `adapter.health.updated` event whose payload `status` matches the backlog view names:

| Code | Status | When |
|---|---|---|
| `not_ready` | `waiting_for_evidence` | the work exists, but its result or score is not there yet |
| `evidence_missing` | `waiting_for_evidence` | the work is done, but its proof is missing |
| `unavailable` | `blocked` | the upstream cannot be reached; any exception that is not an `AdapterError` also lands here |
| `unauthorized` | `blocked` | credentials are refused |
| `invalid_request` | `blocked` | the request breaks the contract, for example a float in a knowledge record |
| `invalid_response` | `blocked` | the response fails the contract schema (`validate`), or cannot be turned into events |
| `not_found` | `blocked` | an unknown task, engine version, model, record or node |

The event keeps only the `AdapterError` message, capped at 200 characters. Text from any other exception is not copied, because it can carry hosts or credentials.

## Boundaries

- **Published interfaces only.** An adapter reads a system's published interface: an HTTP API, a release manifest, an export, or a documented boundary module. It never reads another repository's source files, database or private modules.
- **Dependencies.** The modules in `src/adapters/` import only `node:crypto`, each other and `../types.js`. A test enforces this; a real adapter that needs network access changes that test on purpose.
- **Writes.** `submit` (agent runner) and `assert` (knowledge) are the only writes. They are separate interfaces (`AgentRunner`, `KnowledgeStore`), and the service does not call them in v0.1. Read-side code takes the reader interfaces.
- **Schema validation.** Validation with Ajv runs in tests and in `npm run contracts:check`. Ajv is a dev dependency, so the runtime image is unchanged. A real adapter must validate its responses before the service uses them; see `SECURITY.md`.

## Versioning rules

1. **Schema ids.** A contract's id is `knitweb.control.adapter.<name>/v<major>`, and every message carries it in `schema`. A message with an unknown id or major version is rejected (`invalid_response`, so `blocked`).
2. **Breaking changes need a new major.** These need `v2`, in a new schema file, with `v1` kept until no adapter emits it:
   - removing or renaming a field;
   - making an optional field required;
   - narrowing a type, pattern or enum;
   - changing a field's meaning;
   - changing an event mapping or idempotency key.
3. **Additive changes keep the id.** A new optional field, a new message `kind`, or a new enum value the control plane already handles keeps the same id. Because schemas are closed, land the schema, types, samples and contract tests in one pull request before any adapter sends the new field.
4. **Event types.** A new event `type` is additive within `knitweb.control.event/v1`. Add it to `eventTypes` in `src/types.ts` and to the event schema; a test keeps the two equal.
5. **Content ids never change.** The CID encoding is part of the knowledge contract. Changing it changes every record id, so it is never a minor change.

## Adding a real adapter

1. **Implement.** Implement the reader interface of the contract (and the write interface only if it is needed), backed by the system's published interface.
2. **Run the contract suite.** Call `runAgentRunnerContract`, `runMolgangContract`, `runNumeraiContract`, `runKnowledgeContract` or `runPulseContract` from `src/test/contracts/`, with a harness for the real adapter.
   - Hooks the harness cannot provide, such as settling a task or injecting a failure, make their tests skip instead of pass.
   - Tests never call live services in CI. A real-adapter suite runs against a recorded fixture or a local instance.
3. **Add samples.** Add sample payloads from the real system to `schemas/examples/` (no secrets or personal data), and check them with `npm run contracts:check`.

```bash
npm test                   # contract suites against the fakes, schema and CID tests
npm run contracts:check    # validate schemas/examples/*.json, or files given as arguments
```
