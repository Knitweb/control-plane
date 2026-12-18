/**
 * Pulse contract (`knitweb.control.adapter.pulse/v1`), read-only: liveness, actor balances and
 * Lens delegation results of a Knitweb/pulse node's App gateway, the one documented HTTP/JSON
 * interface a node serves (Knitweb/pulse `docs/API.md`, `spec/openapi/pulse-node-v1.yaml`).
 *
 * This is also the data behind Pulse/Lens/Monitor as a whole: a node's `GET /` and `GET /balance`
 * are exactly what `knitweb-monitor`'s "Nodes" panel polls for liveness and PLS balance
 * (Knitweb/monitor README, "What it shows"), and `POST /interpret` is the Lens delegation seam
 * (Knitweb/pulse `docs/LENS_INTERPRET_ENDPOINT.md`): Pulse forwards a query and a read-only
 * fabric snapshot to a host-registered Lens and returns the result, writing nothing. A real
 * adapter reads only these gateway responses, never a node's daemon wire protocol, its ledger
 * files, or Molgang/Monitor's own source or database.
 */
import { createHash } from 'node:crypto'
import { AdapterError, type AdapterErrorCode, type AdapterInfo, contractIds, type Observation } from './contract.js'

export const PULSE_CONTRACT = contractIds.pulse

export type JsonObject = { [key: string]: unknown }

/** `GET /` — `GatewayHealth` (`spec/openapi/pulse-node-v1.yaml`): always open, even with a token set. */
export interface NodeHealth {
  schema: typeof PULSE_CONTRACT
  kind: 'node_health'
  node_id: string
  ok: true
  app: string
}

/** `GET /balance?id=` — `GatewayActor`: the actor's address and PLS balance. */
export interface ActorBalance {
  schema: typeof PULSE_CONTRACT
  kind: 'actor_balance'
  node_id: string
  id: string
  address: string
  pulses: number
}

/**
 * `POST /interpret` — `GatewayInterpret` on `200 OK` only: the Lens answered. The `501`
 * (no Lens installed) and `502` (Lens raised) responses are not wire messages of this contract;
 * a real adapter turns them into `not_ready` and `unavailable` (`docs/LENS_INTERPRET_ENDPOINT.md`).
 */
export interface Interpretation {
  schema: typeof PULSE_CONTRACT
  kind: 'interpretation'
  node_id: string
  query: string
  result: unknown
}

export interface PulseReader {
  info(): AdapterInfo
  /** Throws `unavailable` when the node cannot be reached. */
  nodeHealth(nodeId: string): Promise<NodeHealth>
  /** Throws `unauthorized` when the gateway token is refused, `unavailable` when unreachable. */
  actorBalance(nodeId: string, actorId: string): Promise<ActorBalance>
  /**
   * Delegates `query` to the node's Lens. Throws `not_ready` for the gateway's `501`
   * (no Lens registered yet), `unavailable` for its `502` (the Lens raised).
   */
  interpret(nodeId: string, query: string, params?: JsonObject): Promise<Interpretation>
}

const shortHash = (value: string): string => createHash('sha256').update(value).digest('hex').slice(0, 16)

/**
 * Parses the gateway's `GET /` body (`GatewayHealth`) into a `node_health` message. A real
 * adapter calls this on the parsed JSON body of the HTTP response; it never trusts the shape
 * without checking it first, because the gateway is a system this adapter reads, not code it
 * controls.
 */
export function parseGatewayHealth(raw: unknown, nodeId: string): NodeHealth {
  const body = raw as JsonObject
  if (typeof raw !== 'object' || raw === null || body.ok !== true || typeof body.app !== 'string') {
    throw new AdapterError('invalid_response', 'GET / did not match GatewayHealth')
  }
  return { schema: PULSE_CONTRACT, kind: 'node_health', node_id: nodeId, ok: true, app: body.app }
}

/** Parses the gateway's `GET /balance` body (`GatewayActor`) into an `actor_balance` message. */
export function parseGatewayActor(raw: unknown, nodeId: string): ActorBalance {
  const body = raw as JsonObject
  if (
    typeof raw !== 'object' ||
    raw === null ||
    typeof body.id !== 'string' ||
    typeof body.address !== 'string' ||
    !Number.isInteger(body.pulses)
  ) {
    throw new AdapterError('invalid_response', 'GET /balance did not match GatewayActor')
  }
  return { schema: PULSE_CONTRACT, kind: 'actor_balance', node_id: nodeId, id: body.id, address: body.address, pulses: body.pulses as number }
}

/**
 * Parses the gateway's `POST /interpret` body (`GatewayInterpret`) into an `interpretation`
 * message, or throws the failure the gateway's own contract defines
 * (`docs/LENS_INTERPRET_ENDPOINT.md`): `not_ready` for its `501` (`no-interpreter-installed`),
 * `unavailable` for its `502` (`interpreter-error`, the Lens's own error text never surfaced).
 */
export function parseGatewayInterpret(raw: unknown, nodeId: string): Interpretation {
  const body = raw as JsonObject
  if (typeof raw !== 'object' || raw === null || typeof body.ok !== 'boolean' || typeof body.lens !== 'boolean' || typeof body.query !== 'string') {
    throw new AdapterError('invalid_response', '/interpret did not match GatewayInterpret')
  }
  if (body.ok === true) {
    return { schema: PULSE_CONTRACT, kind: 'interpretation', node_id: nodeId, query: body.query, result: body.result }
  }
  if (body.reason === 'no-interpreter-installed') throw new AdapterError('not_ready', 'no-interpreter-installed')
  if (body.reason === 'interpreter-error') throw new AdapterError('unavailable', 'interpreter-error')
  throw new AdapterError('invalid_response', '/interpret failure carried no known reason')
}

export function pulseObservations(message: NodeHealth | ActorBalance | Interpretation): Observation[] {
  if (message.kind === 'node_health') {
    return [
      {
        type: 'pulse.node.updated',
        subject: { kind: 'pulse.node', id: message.node_id },
        idempotency_key: `pulse:${message.node_id}:health:${message.ok}:${message.app}`,
        payload: message,
      },
    ]
  }
  if (message.kind === 'actor_balance') {
    return [
      {
        type: 'pulse.balance.updated',
        subject: { kind: 'pulse.actor', id: `${message.node_id}/${message.id}` },
        idempotency_key: `pulse:${message.node_id}:balance:${message.id}:${message.address}:${message.pulses}`,
        payload: message,
      },
    ]
  }
  const queryHash = shortHash(message.query)
  return [
    {
      type: 'pulse.interpretation.recorded',
      subject: { kind: 'pulse.interpretation', id: `${message.node_id}/${queryHash}` },
      idempotency_key: `pulse:${message.node_id}:interpret:${queryHash}:${shortHash(JSON.stringify(message.result))}`,
      payload: message,
    },
  ]
}

interface FakeNode {
  app: string
  actors: Map<string, { address: string; pulses: number }>
  lens: ((query: string, params: JsonObject) => unknown) | undefined
}

/** In-memory Pulse gateway, seeded with nodes, their actors and an optional Lens per node. */
export class InMemoryPulse implements PulseReader {
  private readonly nodes = new Map<string, FakeNode>()
  private failure: AdapterError | undefined

  constructor(private readonly baseUri = 'memory://pulse') {}

  info(): AdapterInfo {
    return { system: 'pulse', contract: PULSE_CONTRACT, base_uri: this.baseUri }
  }

  failNext(code: AdapterErrorCode): void {
    this.failure = new AdapterError(code, `injected ${code}`)
  }

  addNode(nodeId: string, app: string): void {
    this.nodes.set(nodeId, { app, actors: new Map(), lens: undefined })
  }

  setActor(nodeId: string, actorId: string, address: string, pulses: number): void {
    this.node(nodeId).actors.set(actorId, { address, pulses })
  }

  setLens(nodeId: string, lens: ((query: string, params: JsonObject) => unknown) | undefined): void {
    this.node(nodeId).lens = lens
  }

  private check(): void {
    const failure = this.failure
    this.failure = undefined
    if (failure) throw failure
  }

  private node(nodeId: string): FakeNode {
    const node = this.nodes.get(nodeId)
    if (!node) throw new AdapterError('not_found', 'unknown node')
    return node
  }

  // Each method below builds the gateway's own JSON body — exactly what `res.json()` would give
  // a real HTTP client — and hands it to the same `parseGatewayX` function a real adapter calls,
  // so the fake exercises the real parsing and failure-mapping path, not just typed objects.

  async nodeHealth(nodeId: string): Promise<NodeHealth> {
    this.check()
    const node = this.node(nodeId)
    return parseGatewayHealth({ ok: true, app: node.app }, nodeId)
  }

  async actorBalance(nodeId: string, actorId: string): Promise<ActorBalance> {
    this.check()
    this.node(nodeId)
    const actor = this.node(nodeId).actors.get(actorId) ?? { address: '', pulses: 0 }
    return parseGatewayActor({ id: actorId, address: actor.address, pulses: actor.pulses }, nodeId)
  }

  async interpret(nodeId: string, query: string, params: JsonObject = {}): Promise<Interpretation> {
    this.check()
    const node = this.node(nodeId)
    const body: JsonObject = node.lens
      ? ((): JsonObject => {
          try {
            return { ok: true, lens: true, query, result: node.lens?.(query, params) }
          } catch {
            // The Lens is untrusted host code; its own error text is never surfaced (docs/LENS_INTERPRET_ENDPOINT.md).
            return { ok: false, lens: true, reason: 'interpreter-error', query }
          }
        })()
      : { ok: false, lens: false, reason: 'no-interpreter-installed', query, nodes: 0, edges: 0 }
    return parseGatewayInterpret(body, nodeId)
  }
}
