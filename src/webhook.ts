import { randomUUID } from 'node:crypto'
import type { ControlEvent, EventType, ProvenanceRef } from './types.js'

type JsonObject = Record<string, unknown>
type FieldValue = string | number | null

export interface ProjectItemState {
  owner?: string
  project_node_id?: string
  project_number?: number
  item_node_id?: string
  content_node_id?: string
  content_type?: string
  archived: boolean
  /** The project field this delivery changed, with its old and new value when GitHub sends them. */
  field?: {
    node_id?: string
    name?: string
    type?: string
    from?: FieldValue
    to?: FieldValue
  }
}

export interface GithubEventPayload {
  action: string
  sender?: string
  number?: number
  /** Issue or pull request state (`open`, `closed`, `merged`), or a workflow run's conclusion. */
  state?: string
  commit_sha?: string
  labels?: string[]
  /** The label added or removed by a `labeled` or `unlabeled` action. */
  label?: string
  project_item?: ProjectItemState
  raw: unknown
}

// GitHub sends ISO 8601 with a `Z` or numeric offset, e.g. 2026-12-17T10:00:00Z.
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/
// SHA-1 or SHA-256 object ids; an all-zero id means "no commit" in GitHub payloads.
const COMMIT_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

function record(value: unknown): JsonObject | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as JsonObject) : undefined
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function numberValue(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined
}

function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>)
}

function timestamp(value: unknown): string | undefined {
  const text = stringValue(value)
  if (!text || !ISO_TIMESTAMP.test(text)) return undefined
  const time = Date.parse(text)
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined
}

function commitSha(value: unknown): string | undefined {
  const sha = stringValue(value)?.toLowerCase()
  return sha && COMMIT_SHA.test(sha) && !/^0+$/.test(sha) ? sha : undefined
}

function labelNames(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  const names = value.map((label) => stringValue(record(label)?.name)).filter((name) => name !== undefined)
  return [...new Set(names)]
}

/** Project field values arrive as text, numbers, dates, or option/iteration objects. */
function fieldValue(value: unknown): FieldValue | undefined {
  if (value === null) return null
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const object = record(value)
  return stringValue(object?.name) ?? stringValue(object?.title)
}

function projectItemState(item: JsonObject, body: JsonObject): ProjectItemState {
  const change = record(record(body.changes)?.field_value)
  const state: ProjectItemState = {
    ...optional('owner', stringValue(record(body.organization)?.login)),
    ...optional('project_node_id', stringValue(item.project_node_id)),
    ...optional('project_number', numberValue(change?.project_number)),
    ...optional('item_node_id', stringValue(item.node_id)),
    ...optional('content_node_id', stringValue(item.content_node_id)),
    ...optional('content_type', stringValue(item.content_type)),
    archived: stringValue(item.archived_at) !== undefined,
  }
  if (change) {
    state.field = {
      ...optional('node_id', stringValue(change.field_node_id)),
      ...optional('name', stringValue(change.field_name)),
      ...optional('type', stringValue(change.field_type)),
      ...optional('from', fieldValue(change.from)),
      ...optional('to', fieldValue(change.to)),
    }
  }
  return state
}

export function normalizeGithubWebhook(
  eventName: string | undefined,
  deliveryId: string | undefined,
  payload: unknown,
  receivedAt: Date = new Date(),
): ControlEvent<GithubEventPayload> {
  const body = record(payload) ?? {}
  const repositoryName = stringValue(record(body.repository)?.full_name)
  const repository = repositoryName ?? 'unknown/unknown'
  const action = stringValue(body.action) ?? 'unknown'
  const name = eventName ?? 'unknown'
  const type: EventType =
    name === 'issues'
      ? 'github.issue.updated'
      : name === 'pull_request'
        ? 'github.pull_request.updated'
        : name === 'workflow_run'
          ? 'github.workflow.completed'
          : name === 'projects_v2_item'
            ? 'github.project_item.updated'
            : 'adapter.health.updated'

  const issue = record(body.issue)
  const pull = record(body.pull_request)
  const run = record(body.workflow_run)
  const item = record(body.projects_v2_item)
  const head = record(pull?.head)

  const issueNumber = numberValue(issue?.number)
  const pullNumber = numberValue(pull?.number)
  const workflowId = numberValue(run?.id)
  const projectItem = item ? projectItemState(item, body) : undefined
  const subjectId = issueNumber
    ? `${repository}#${issueNumber}`
    : pullNumber
      ? `${repository}#${pullNumber}`
      : workflowId
        ? `${repository}/workflow/${workflowId}`
        : projectItem
          ? `project/${projectItem.project_node_id ?? 'unknown'}/item/${projectItem.item_node_id ?? numberValue(item?.id) ?? 'unknown'}`
          : `${repository}/${name}`

  const state = issue
    ? stringValue(issue.state)
    : pull
      ? pull.merged === true
        ? 'merged'
        : stringValue(pull.state)
      : run
        ? (stringValue(run.conclusion) ?? stringValue(run.status))
        : undefined
  const sha = commitSha(head?.sha) ?? commitSha(run?.head_sha)
  const ref = stringValue(head?.ref) ?? stringValue(run?.head_branch)
  const labels = labelNames(issue?.labels) ?? labelNames(pull?.labels)
  const changedLabel =
    action === 'labeled' || action === 'unlabeled' ? stringValue(record(body.label)?.name) : undefined

  const received = receivedAt.toISOString()
  const occurred =
    timestamp(issue?.updated_at) ?? timestamp(pull?.updated_at) ?? timestamp(run?.updated_at) ?? timestamp(item?.updated_at)

  // Project items are owned by an organization, not a repository; link the project instead.
  const projectOnly = projectItem !== undefined && repositoryName === undefined
  const projectUri = projectItem?.owner
    ? `https://github.com/orgs/${projectItem.owner}${projectItem.project_number ? `/projects/${projectItem.project_number}` : ''}`
    : 'https://github.com/'
  const provenance: ProvenanceRef = {
    uri: projectOnly ? projectUri : `https://github.com/${repository}`,
    ...optional('sha', sha),
  }
  const event: ControlEvent<GithubEventPayload> = {
    schema: 'knitweb.control.event/v1',
    id: randomUUID(),
    type,
    occurred_at: occurred ?? received,
    occurred_at_source: occurred ? 'payload' : 'receipt',
    received_at: received,
    source: { system: 'github', ...(projectOnly ? {} : { repository }), ...optional('ref', ref) },
    subject: { kind: name, id: subjectId },
    payload: {
      action,
      ...optional('sender', stringValue(record(body.sender)?.login)),
      ...optional('number', issueNumber ?? pullNumber),
      ...optional('state', state),
      ...optional('commit_sha', sha),
      ...optional('labels', labels),
      ...optional('label', changedLabel),
      ...optional('project_item', projectItem),
      raw: payload,
    },
    idempotency_key: `github:${deliveryId ?? `${name}:${repository}:${subjectId}:${action}`}`,
    provenance: [provenance],
  }
  if (deliveryId) event.correlation_id = deliveryId
  return event
}
