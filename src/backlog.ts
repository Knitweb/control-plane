/**
 * Cross-repository backlog model: dependency edges from issue and pull request text,
 * groupings, and the Now / Blocked / Waiting for Evidence / Security / Ready for Release
 * views. Everything here is pure, so it runs the same on live data and on fixtures.
 * Issue and pull request text is untrusted: it is only parsed and escaped, never executed.
 */

export type ItemKind = 'issue' | 'pull_request'

/** One open issue or pull request as collected from GitHub. */
export interface RawItem {
  repo: string
  number: number
  kind: ItemKind
  title: string
  url: string
  body: string
  labels: string[]
  assignees: string[]
  created_at: string
  updated_at: string
  /** Pull requests only. */
  draft?: boolean
  /** Pull requests only: GitHub `reviewDecision` (APPROVED, CHANGES_REQUESTED, REVIEW_REQUIRED or null). */
  review_decision?: string | null
  /** Pull requests only: check rollup state of the head commit (SUCCESS, FAILURE, PENDING, ...). */
  checks?: string | null
  /** Pull requests only: MERGEABLE, CONFLICTING or UNKNOWN. */
  mergeable?: string | null
}

export interface Scope {
  owners: string[]
  repos: string[]
}

export type EdgeType = 'depends_on' | 'blocked_by' | 'part_of' | 'fixes' | 'refs'

/**
 * `open`: the target is in the collected set. `closed_or_missing`: the target's repository is in
 * scope but the target is not open there. `out_of_scope`: its state is unknown.
 */
export type TargetState = 'open' | 'closed_or_missing' | 'out_of_scope'

export interface Edge {
  from: string
  to: string
  type: EdgeType
  cross_repo: boolean
  target: TargetState
}

export type Status =
  | 'blocked'
  | 'ready_for_release'
  | 'waiting_for_evidence'
  | 'draft'
  | 'in_review'
  | 'in_progress'
  | 'todo'

export interface BacklogItem {
  key: string
  repo: string
  number: number
  kind: ItemKind
  title: string
  url: string
  owners: string[]
  priority: string | null
  labels: string[]
  status: Status
  draft?: boolean
  review_decision?: string | null
  checks?: string | null
  mergeable?: string | null
  dependencies: { type: EdgeType; to: string; target: TargetState }[]
  /** Open items that block this one, plus `label:status:blocked` when the label is set. */
  blocked_by: string[]
  acceptance_criteria: { present: boolean; items: number; checked: number }
  evidence: { required: boolean; supplied_by: string[]; linked_pull_requests: string[] }
  /** Fields an active issue is missing: owner, priority, acceptance_criteria. */
  gaps: string[]
  created_at: string
  updated_at: string
}

export interface Views {
  now: string[]
  blocked: string[]
  waiting_for_evidence: string[]
  security: string[]
  ready_for_release: string[]
}

export interface Backlog {
  schema: 'knitweb.control.backlog/v1'
  generated_at: string
  scope: Scope
  totals: Record<string, number>
  items: BacklogItem[]
  edges: Edge[]
  groups: {
    by_repo: Record<string, string[]>
    by_label: Record<string, Record<string, string[]>>
    by_epic: Record<string, string[]>
    by_status: Record<string, string[]>
  }
  views: Views
  gaps: { key: string; missing: string[] }[]
  warnings: string[]
}

export const viewRules: Record<keyof Views, { title: string; rule: string }> = {
  now: { title: 'Now', rule: 'open, `priority:P0`, not blocked, not a draft' },
  blocked: {
    title: 'Blocked',
    rule: '`status:blocked` label, or a `depends on` / `blocked by` reference to an item that is still open',
  },
  waiting_for_evidence: {
    title: 'Waiting for Evidence',
    rule:
      'evidence required (`evidence:required` on the item or on an issue a pull request links to), work up for review (a non-draft pull request, or an issue with one linked) and no `Evidence` section in any of them; not blocked',
  },
  security: { title: 'Security', rule: 'label `area:security`, `kind:security` or `security`' },
  ready_for_release: {
    title: 'Ready for Release',
    rule:
      'open pull request, not a draft, not blocked, checks green, no changes requested or review pending, no merge conflict, evidence supplied when required',
  },
}

const linkTypes: EdgeType[] = ['fixes', 'part_of', 'refs']
const blockingTypes: EdgeType[] = ['depends_on', 'blocked_by']

// ---------------------------------------------------------------------------------------------
// Reference extraction

const ref = String.raw`(?:https?://github\.com/[\w.-]+/[\w.-]+/(?:issues|pull)/\d+|(?:[\w.-]+/[\w.-]+)?#\d+)`
const separator = String.raw`(?:\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*|\s+)`
const keywords: { type: EdgeType | 'blocks'; pattern: string }[] = [
  { type: 'depends_on', pattern: String.raw`depends\s+on` },
  { type: 'blocked_by', pattern: String.raw`blocked\s+by` },
  { type: 'blocks', pattern: String.raw`blocks` },
  { type: 'part_of', pattern: String.raw`part\s+of` },
  { type: 'fixes', pattern: String.raw`(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?)` },
  { type: 'refs', pattern: String.raw`refs?` },
]
const phrase = new RegExp(
  String.raw`\b(${keywords.map((keyword) => keyword.pattern).join('|')})[*_]*\s*:?[*_]*\s*(${ref}(?:${separator}${ref})*)`,
  'gi',
)
const singleRef = new RegExp(
  String.raw`https?://github\.com/([\w.-]+)/([\w.-]+)/(?:issues|pull)/(\d+)|(?:([\w.-]+)/([\w.-]+))?#(\d+)`,
  'gi',
)

/** Drops HTML comments; an unclosed comment hides the rest of the text, as it does on GitHub. */
function withoutComments(text: string): string {
  let out = ''
  let index = 0
  for (;;) {
    const start = text.indexOf('<!--', index)
    if (start < 0) return out + text.slice(index)
    out += `${text.slice(index, start)} `
    const end = text.indexOf('-->', start + 4)
    if (end < 0) return out
    index = end + 3
  }
}

/** Removes text that must not produce references: code, HTML comments and quoted replies. */
export function stripNonProse(body: string): string {
  return withoutComments(body.replace(/^(```|~~~)[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, ''))
    .replace(/`[^`\n]*`/g, '')
    .replace(/^\s*>.*$/gm, '')
    .replace(/\[([^\]\n]*)\]\(([^)\s]+)\)/g, '$2')
}

function keywordType(word: string): EdgeType | 'blocks' {
  const lower = word.toLowerCase()
  for (const keyword of keywords) {
    if (new RegExp(`^${keyword.pattern}$`, 'i').test(lower)) return keyword.type
  }
  return 'refs'
}

/** Dependency references in `body`, written relative to `repo`; keys are `owner/repo#N`. */
export function extractReferences(repo: string, body: string): { type: EdgeType | 'blocks'; to: string }[] {
  const found: { type: EdgeType | 'blocks'; to: string }[] = []
  for (const match of stripNonProse(body).matchAll(phrase)) {
    const type = keywordType(match[1] ?? '')
    for (const target of (match[2] ?? '').matchAll(singleRef)) {
      const [, urlOwner, urlName, urlNumber, owner, name, number] = target
      const targetRepo = urlOwner && urlName ? `${urlOwner}/${urlName}` : owner && name ? `${owner}/${name}` : repo
      const targetNumber = Number(urlNumber ?? number)
      if (Number.isSafeInteger(targetNumber) && targetNumber > 0) found.push({ type, to: `${targetRepo}#${targetNumber}` })
    }
  }
  return found
}

function acceptanceCriteria(body: string): BacklogItem['acceptance_criteria'] {
  const prose = stripNonProse(body)
  const lines = prose.split('\n')
  const start = lines.findIndex((line) => /^\s*#{1,6}\s*acceptance criteria\b/i.test(line) || /^\s*\*\*acceptance criteria/i.test(line))
  let section: string[] = []
  if (start >= 0) {
    const rest = lines.slice(start + 1)
    const end = rest.findIndex((line) => /^\s*#{1,6}\s/.test(line))
    section = (end >= 0 ? rest.slice(0, end) : rest).filter((line) => /^\s*(?:[-*+]|\d+[.)])\s+\S/.test(line))
  } else {
    section = lines.filter((line) => /^\s*[-*+]\s+\[[ xX]\]/.test(line))
  }
  const checked = section.filter((line) => /^\s*(?:[-*+]|\d+[.)])\s+\[[xX]\]/.test(line)).length
  return { present: start >= 0 || section.length > 0, items: section.length, checked }
}

function hasEvidenceSection(body: string): boolean {
  return /^\s*(?:#{1,6}\s*evidence\b|\*\*evidence\b)/im.test(stripNonProse(body))
}

// ---------------------------------------------------------------------------------------------
// Model

const lower = (value: string) => value.toLowerCase()
const repoOf = (key: string) => key.slice(0, key.lastIndexOf('#'))
const numberOf = (key: string) => Number(key.slice(key.lastIndexOf('#') + 1))

function compareKeys(a: string, b: string): number {
  const byRepo = lower(repoOf(a)).localeCompare(lower(repoOf(b)))
  return byRepo !== 0 ? byRepo : numberOf(a) - numberOf(b)
}

function priorityOf(labels: string[]): string | null {
  for (const label of labels) {
    const match = /^priority:\s*(.+)$/i.exec(label)
    if (match?.[1]) return match[1].trim()
  }
  return null
}

function priorityRank(priority: string | null): number {
  const match = /^P(\d+)$/i.exec(priority ?? '')
  return match?.[1] ? Number(match[1]) : Number.MAX_SAFE_INTEGER
}

const isBlockedLabel = (label: string) => /^status:\s*blocked$/i.test(label)
const isSecurityLabel = (label: string) => /^(?:(?:area|kind):\s*)?security$/i.test(label)
const isEvidenceLabel = (label: string) => /^evidence:\s*required$/i.test(label)

function push(map: Record<string, string[]>, key: string, value: string): void {
  ;(map[key] ??= []).push(value)
}

function sortedRecord<T>(record: Record<string, T>, compare?: (a: string, b: string) => number): Record<string, T> {
  return Object.fromEntries(Object.entries(record).sort(([a], [b]) => (compare ? compare(a, b) : a.localeCompare(b))))
}

/** Builds the backlog model from open items. `scope` decides which unseen targets count as closed. */
export function buildBacklog(raw: RawItem[], scope: Scope, generatedAt: string, warnings: string[] = []): Backlog {
  const byKey = new Map<string, RawItem>()
  for (const item of raw) byKey.set(lower(`${item.repo}#${item.number}`), item)
  const canonical = (key: string) => {
    const item = byKey.get(lower(key))
    return item ? `${item.repo}#${item.number}` : key
  }
  const owners = new Set(scope.owners.map(lower))
  const repos = new Set(scope.repos.map(lower))
  const targetState = (key: string): TargetState => {
    if (byKey.has(lower(key))) return 'open'
    const repo = lower(repoOf(key))
    return owners.has(repo.split('/')[0] ?? '') || repos.has(repo) ? 'closed_or_missing' : 'out_of_scope'
  }

  // Edges, deduplicated; `blocks` is stored as `blocked_by` on its target.
  const edgeSet = new Map<string, Edge>()
  const addEdge = (from: string, to: string, type: EdgeType) => {
    if (lower(from) === lower(to)) return
    const id = `${lower(from)} ${type} ${lower(to)}`
    if (!edgeSet.has(id)) {
      edgeSet.set(id, { from, to, type, cross_repo: lower(repoOf(from)) !== lower(repoOf(to)), target: targetState(to) })
    }
  }
  const sortedRaw = [...raw].sort((a, b) => compareKeys(`${a.repo}#${a.number}`, `${b.repo}#${b.number}`))
  for (const item of sortedRaw) {
    const from = `${item.repo}#${item.number}`
    for (const reference of extractReferences(item.repo, `${item.title}\n${item.body}`)) {
      const to = canonical(reference.to)
      if (reference.type === 'blocks') {
        if (byKey.has(lower(to))) addEdge(to, from, 'blocked_by')
      } else {
        addEdge(from, to, reference.type)
      }
    }
  }
  const edges = [...edgeSet.values()].sort(
    (a, b) => compareKeys(a.from, b.from) || compareKeys(a.to, b.to) || a.type.localeCompare(b.type),
  )

  const outgoing = new Map<string, Edge[]>()
  const incoming = new Map<string, Edge[]>()
  for (const edge of edges) {
    ;(outgoing.get(lower(edge.from)) ?? outgoing.set(lower(edge.from), []).get(lower(edge.from))!).push(edge)
    ;(incoming.get(lower(edge.to)) ?? incoming.set(lower(edge.to), []).get(lower(edge.to))!).push(edge)
  }

  const evidenceSection = new Map(sortedRaw.map((item) => [lower(`${item.repo}#${item.number}`), hasEvidenceSection(item.body)]))
  const items: BacklogItem[] = sortedRaw.map((item) => {
    const key = `${item.repo}#${item.number}`
    const out = outgoing.get(lower(key)) ?? []
    const blockedBy = out
      .filter((edge) => blockingTypes.includes(edge.type) && edge.target === 'open')
      .map((edge) => edge.to)
    if (item.labels.some(isBlockedLabel)) blockedBy.push('label:status:blocked')

    let linkedPullRequests: string[] = []
    let required = item.labels.some(isEvidenceLabel)
    if (item.kind === 'issue') {
      linkedPullRequests = (incoming.get(lower(key)) ?? [])
        .filter((edge) => linkTypes.includes(edge.type) && byKey.get(lower(edge.from))?.kind === 'pull_request')
        .map((edge) => edge.from)
    } else {
      required ||= out.some(
        (edge) => linkTypes.includes(edge.type) && (byKey.get(lower(edge.to))?.labels.some(isEvidenceLabel) ?? false),
      )
    }
    const suppliedBy = [key, ...linkedPullRequests].filter((candidate) => evidenceSection.get(lower(candidate)))
    const criteria = acceptanceCriteria(item.body)
    const priority = priorityOf(item.labels)
    const gaps =
      item.kind === 'issue'
        ? [
            ...(item.assignees.length === 0 ? ['owner'] : []),
            ...(priority === null ? ['priority'] : []),
            ...(criteria.present ? [] : ['acceptance_criteria']),
          ]
        : []

    const result: BacklogItem = {
      key,
      repo: item.repo,
      number: item.number,
      kind: item.kind,
      title: item.title,
      url: item.url,
      owners: [...item.assignees].sort(),
      priority,
      labels: [...item.labels].sort(),
      status: 'todo',
      dependencies: out.map((edge) => ({ type: edge.type, to: edge.to, target: edge.target })),
      blocked_by: [...new Set(blockedBy)],
      acceptance_criteria: criteria,
      evidence: { required, supplied_by: [...new Set(suppliedBy)], linked_pull_requests: linkedPullRequests },
      gaps,
      created_at: item.created_at,
      updated_at: item.updated_at,
    }
    if (item.kind === 'pull_request') {
      result.draft = item.draft ?? false
      result.review_decision = item.review_decision ?? null
      result.checks = item.checks ?? null
      result.mergeable = item.mergeable ?? null
    }
    return result
  })

  const views: Views = { now: [], blocked: [], waiting_for_evidence: [], security: [], ready_for_release: [] }
  for (const item of items) {
    const blocked = item.blocked_by.length > 0
    const isPull = item.kind === 'pull_request'
    const evidenceMissing = item.evidence.required && item.evidence.supplied_by.length === 0
    // Drafts are still being written; evidence is only expected once a pull request is up for review.
    const workInFlight = isPull
      ? !item.draft
      : item.evidence.linked_pull_requests.some((key) => byKey.get(lower(key))?.draft !== true)
    const ready =
      isPull &&
      !blocked &&
      !item.draft &&
      item.checks === 'SUCCESS' &&
      item.review_decision !== 'CHANGES_REQUESTED' &&
      item.review_decision !== 'REVIEW_REQUIRED' &&
      item.mergeable !== 'CONFLICTING' &&
      !evidenceMissing
    const waiting = !blocked && evidenceMissing && workInFlight

    if (blocked) views.blocked.push(item.key)
    if (ready) views.ready_for_release.push(item.key)
    if (waiting) views.waiting_for_evidence.push(item.key)
    if (!blocked && !item.draft && /^P0$/i.test(item.priority ?? '')) views.now.push(item.key)
    if (item.labels.some(isSecurityLabel)) views.security.push(item.key)

    item.status = blocked
      ? 'blocked'
      : ready
        ? 'ready_for_release'
        : waiting
          ? 'waiting_for_evidence'
          : item.draft
            ? 'draft'
            : isPull
              ? 'in_review'
              : item.evidence.linked_pull_requests.length > 0
                ? 'in_progress'
                : 'todo'
  }
  const rank = new Map(items.map((item) => [item.key, priorityRank(item.priority)]))
  views.now.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0) || compareKeys(a, b))

  const byRepo: Record<string, string[]> = {}
  const byLabel: Record<string, Record<string, string[]>> = { priority: {}, area: {}, epic: {} }
  const byEpic: Record<string, string[]> = {}
  const byStatus: Record<string, string[]> = {}
  for (const item of items) {
    push(byRepo, item.repo, item.key)
    push(byStatus, item.status, item.key)
    const prefixes = new Set<string>()
    for (const label of item.labels) {
      const match = /^([^:]+):\s*(.+)$/.exec(label)
      const prefix = match?.[1] ? lower(match[1].trim()) : 'other'
      const value = match?.[2] ? match[2].trim() : label
      push((byLabel[prefix] ??= {}), value, item.key)
      prefixes.add(prefix)
    }
    for (const prefix of ['priority', 'area', 'epic']) {
      if (!prefixes.has(prefix)) push(byLabel[prefix]!, '(none)', item.key)
    }
    const epics = [
      ...item.labels.flatMap((label) => /^epic:\s*(.+)$/i.exec(label)?.[1]?.trim() ?? []).map((name) => `epic:${name}`),
      ...item.dependencies.filter((dependency) => dependency.type === 'part_of').map((dependency) => dependency.to),
    ]
    for (const epic of epics.length > 0 ? epics : ['(none)']) push(byEpic, epic, item.key)
  }

  const count = (kind: ItemKind) => items.filter((item) => item.kind === kind).length
  const gapList = items.filter((item) => item.gaps.length > 0).map((item) => ({ key: item.key, missing: item.gaps }))
  return {
    schema: 'knitweb.control.backlog/v1',
    generated_at: generatedAt,
    scope: { owners: [...scope.owners], repos: [...scope.repos] },
    totals: {
      items: items.length,
      issues: count('issue'),
      pull_requests: count('pull_request'),
      repositories: Object.keys(byRepo).length,
      edges: edges.length,
      cross_repo_edges: edges.filter((edge) => edge.cross_repo).length,
      now: views.now.length,
      blocked: views.blocked.length,
      waiting_for_evidence: views.waiting_for_evidence.length,
      security: views.security.length,
      ready_for_release: views.ready_for_release.length,
      items_with_gaps: gapList.length,
    },
    items,
    edges,
    groups: {
      by_repo: sortedRecord(byRepo, (a, b) => lower(a).localeCompare(lower(b))),
      by_label: sortedRecord(
        Object.fromEntries(Object.entries(byLabel).map(([prefix, values]) => [prefix, sortedRecord(values)])),
      ),
      by_epic: sortedRecord(byEpic),
      by_status: sortedRecord(byStatus),
    },
    views,
    gaps: gapList,
    warnings: [...warnings],
  }
}

// ---------------------------------------------------------------------------------------------
// Markdown view

/** Escapes untrusted text for a Markdown table cell. */
export function cell(text: string): string {
  return text
    .replace(/[\r\n]+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/\\/g, '\\\\')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\|/g, '\\|')
    .replace(/@/g, '@&#8203;')
    .trim()
}

const edgeLabel: Record<EdgeType, string> = {
  depends_on: 'depends on',
  blocked_by: 'blocked by',
  part_of: 'part of',
  fixes: 'fixes',
  refs: 'refs',
}

function itemRow(item: BacklogItem): string {
  const dependencies =
    item.dependencies.length === 0
      ? '—'
      : item.dependencies.map((dependency) => `${edgeLabel[dependency.type]} ${dependency.to} (${dependency.target})`).join('; ')
  const criteria = item.acceptance_criteria.present
    ? `${item.acceptance_criteria.checked}/${item.acceptance_criteria.items}`
    : item.kind === 'issue'
      ? 'missing'
      : '—'
  const evidence = !item.evidence.required
    ? 'not required'
    : item.evidence.supplied_by.length > 0
      ? `supplied by ${item.evidence.supplied_by.join(', ')}`
      : 'required, none yet'
  return `| [${cell(item.key)}](${item.url}) | ${cell(item.title)} | ${cell(item.owners.join(', ') || 'unassigned')} | ${
    item.priority ?? '—'
  } | ${cell(dependencies)} | ${criteria} | ${cell(evidence)} |`
}

function mermaid(backlog: Backlog): string[] {
  const ids = new Map<string, string>()
  const id = (key: string) => {
    if (!ids.has(key)) ids.set(key, `n${ids.size + 1}`)
    return ids.get(key)!
  }
  const label = (key: string) => key.replace(/"/g, '#quot;').replace(/#(\d+)$/, ' #35;$1')
  const lines = ['```mermaid', 'graph LR']
  for (const edge of backlog.edges) {
    const arrow = edge.type === 'refs' ? '-.->' : '-->'
    lines.push(`  ${id(edge.from)}["${label(edge.from)}"] ${arrow}|${edgeLabel[edge.type]}| ${id(edge.to)}["${label(edge.to)}"]`)
  }
  const blocked = backlog.views.blocked.filter((key) => ids.has(key)).map((key) => ids.get(key))
  if (blocked.length > 0) {
    lines.push('  classDef blocked fill:#fde2e2,stroke:#c0392b')
    lines.push(`  class ${blocked.join(',')} blocked`)
  }
  lines.push('```')
  return lines
}

function countTable(heading: string, groups: Record<string, string[]>): string[] {
  return [`| ${heading} | Items |`, '|---|---|', ...Object.entries(groups).map(([name, keys]) => `| ${cell(name)} | ${keys.length} |`)]
}

/** Renders the backlog as GitHub-flavoured Markdown. */
export function renderMarkdown(backlog: Backlog): string {
  const items = new Map(backlog.items.map((item) => [item.key, item]))
  const scope = [
    ...backlog.scope.owners.map((owner) => `owner \`${cell(owner)}\``),
    ...backlog.scope.repos.map((repo) => `repo \`${cell(repo)}\``),
  ].join(', ')
  const out: string[] = [
    '# Cross-repository backlog',
    '',
    `Generated ${backlog.generated_at} from ${backlog.totals.issues} open issues and ${backlog.totals.pull_requests} open pull requests in ${backlog.totals.repositories} repositories (${scope || 'no scope'}).`,
    '',
    '| View | Items | Rule |',
    '|---|---|---|',
    ...(Object.keys(viewRules) as (keyof Views)[]).map(
      (view) => `| [${viewRules[view].title}](#${viewRules[view].title.toLowerCase().replace(/ /g, '-')}) | ${backlog.views[view].length} | ${viewRules[view].rule} |`,
    ),
    '',
  ]
  for (const view of Object.keys(viewRules) as (keyof Views)[]) {
    out.push(`## ${viewRules[view].title}`, '')
    const keys = backlog.views[view]
    if (keys.length === 0) {
      out.push('_None._', '')
      continue
    }
    out.push(
      '| Item | Title | Owner | Priority | Dependencies | Acceptance criteria | Evidence |',
      '|---|---|---|---|---|---|---|',
      ...keys.map((key) => itemRow(items.get(key)!)),
    )
    if (view === 'blocked') {
      out.push('', 'Blocked by:', '', ...keys.map((key) => `- ${cell(key)}: ${cell(items.get(key)!.blocked_by.join(', '))}`))
    }
    out.push('')
  }

  out.push('## Gaps', '', 'Active issues missing an owner, a priority or acceptance criteria.', '')
  if (backlog.gaps.length === 0) out.push('_None._', '')
  else out.push('| Item | Missing |', '|---|---|', ...backlog.gaps.map((gap) => `| ${cell(gap.key)} | ${gap.missing.join(', ')} |`), '')

  out.push('## Groups', '')
  out.push(
    '| Repository | Issues | Pull requests | Blocked |',
    '|---|---|---|---|',
    ...Object.entries(backlog.groups.by_repo).map(([repo, keys]) => {
      const repoItems = keys.map((key) => items.get(key)!)
      return `| ${cell(repo)} | ${repoItems.filter((item) => item.kind === 'issue').length} | ${
        repoItems.filter((item) => item.kind === 'pull_request').length
      } | ${repoItems.filter((item) => item.status === 'blocked').length} |`
    }),
    '',
  )
  for (const prefix of ['priority', 'area']) {
    out.push(...countTable(prefix[0]!.toUpperCase() + prefix.slice(1), backlog.groups.by_label[prefix] ?? {}), '')
  }
  out.push(...countTable('Epic', backlog.groups.by_epic), '')
  out.push(...countTable('Status', backlog.groups.by_status), '')

  out.push('## Dependencies', '')
  if (backlog.edges.length === 0) out.push('_No references found._', '')
  else {
    out.push(
      'Target state: `open` = in this backlog, `closed_or_missing` = repository in scope but not open there, `out_of_scope` = unknown.',
      '',
      ...backlog.edges.map(
        (edge) => `- ${cell(edge.from)} → ${edgeLabel[edge.type]} → ${cell(edge.to)} (${edge.target}${edge.cross_repo ? ', cross-repo' : ''})`,
      ),
      '',
      ...mermaid(backlog),
      '',
    )
  }
  if (backlog.warnings.length > 0) out.push('## Warnings', '', ...backlog.warnings.map((warning) => `- ${cell(warning)}`), '')
  return out.join('\n')
}
