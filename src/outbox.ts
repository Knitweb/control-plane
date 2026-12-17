import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { AppendResult, ControlEvent, EventStore } from './types.js'

/** Ledger line recording that an already stored idempotency key was received again. */
export interface ReplayRecord {
  schema: 'knitweb.control.replay/v1'
  idempotency_key: string
  event_id: string
  received_at: string
}

interface Delivery {
  eventId: string
  replays: number
}

export class JsonlOutbox implements EventStore {
  private readonly deliveries = new Map<string, Delivery>()
  private readonly events: ControlEvent[] = []
  private loading: Promise<void> | undefined
  // Set when the log ends in a torn line, so the next entry starts on a line of its own.
  private tornTail = false
  // Appends run one at a time, so concurrent copies of a delivery cannot both be stored.
  private tail: Promise<unknown> = Promise.resolve()

  constructor(private readonly filePath: string) {}

  private load(): Promise<void> {
    this.loading ??= this.readLog()
    return this.loading
  }

  private async readLog(): Promise<void> {
    let content: string
    try {
      content = await readFile(this.filePath, 'utf8')
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
    this.tornTail = content.length > 0 && !content.endsWith('\n')
    for (const line of content.split('\n')) {
      if (!line.trim()) continue
      let entry: Partial<ControlEvent> | Partial<ReplayRecord>
      try {
        entry = JSON.parse(line) as Partial<ControlEvent> | Partial<ReplayRecord>
      } catch {
        // Ignore a malformed trailing line; the append-only log remains usable.
        continue
      }
      const key = entry.idempotency_key
      if (!key) continue
      if (entry.schema === 'knitweb.control.replay/v1') {
        const delivery = this.deliveries.get(key)
        if (delivery) delivery.replays += 1
      } else if (!this.deliveries.has(key)) {
        const event = entry as ControlEvent
        this.deliveries.set(key, { eventId: event.id, replays: 0 })
        this.events.push(event)
      }
    }
  }

  private async write(entry: ControlEvent | ReplayRecord): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true })
    await appendFile(this.filePath, `${this.tornTail ? '\n' : ''}${JSON.stringify(entry)}\n`, { mode: 0o600 })
    this.tornTail = false
  }

  append(event: ControlEvent): Promise<AppendResult> {
    const result = this.tail.then(() => this.appendNow(event))
    this.tail = result.catch(() => undefined)
    return result
  }

  private async appendNow(event: ControlEvent): Promise<AppendResult> {
    await this.load()
    const known = this.deliveries.get(event.idempotency_key)
    if (known) {
      const replay: ReplayRecord = {
        schema: 'knitweb.control.replay/v1',
        idempotency_key: event.idempotency_key,
        event_id: known.eventId,
        received_at: event.received_at ?? new Date().toISOString(),
      }
      await this.write(replay)
      known.replays += 1
      return { accepted: false, event_id: known.eventId, replay_count: known.replays }
    }
    await this.write(event)
    this.deliveries.set(event.idempotency_key, { eventId: event.id, replays: 0 })
    this.events.push(event)
    return { accepted: true, event_id: event.id, replay_count: 0 }
  }

  async recent(limit: number): Promise<ControlEvent[]> {
    await this.load()
    return this.events.slice(Math.max(0, this.events.length - limit)).reverse()
  }

  async size(): Promise<number> {
    await this.load()
    return this.events.length
  }
}
