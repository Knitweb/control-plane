import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildBacklog, renderMarkdown, type Backlog, type RawItem, type Scope } from './backlog.js'

/**
 * Collects open issues and pull requests for the configured owners and repositories with the
 * GitHub GraphQL search API, then writes `backlog.json` and `backlog.md`.
 *
 * This is an operator CLI, not part of the webhook service: the service itself makes no outbound
 * requests. The only URL it calls is GitHub's GraphQL endpoint, with a read-only token from
 * `GITHUB_TOKEN` or `GH_TOKEN`. `--fixture` replays recorded or synthetic responses instead, so
 * tests and CI never call GitHub.
 */

export type Transport = (query: string, variables: Record<string, unknown>) => Promise<unknown>

export const searchQuery = `query Backlog($q: String!, $after: String) {
  search(query: $q, type: ISSUE, first: 100, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      __typename
      ... on Issue {
        number title url body createdAt updatedAt
        repository { nameWithOwner }
        labels(first: 50) { nodes { name } }
        assignees(first: 20) { nodes { login } }
      }
      ... on PullRequest {
        number title url body createdAt updatedAt isDraft reviewDecision mergeable
        repository { nameWithOwner }
        labels(first: 50) { nodes { name } }
        assignees(first: 20) { nodes { login } }
        commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
      }
    }
  }
}`

/** GitHub caps every search at 1000 results. */
const searchCap = 1000
const ownerPattern = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/
const repoPattern = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/

/** Validates owners and repositories, so nothing but a name reaches the search query. */
export function parseScope(owners: string[], repos: string[]): Scope {
  const clean = (values: string[]) => [...new Set(values.map((value) => value.trim()).filter(Boolean))]
  const scope = { owners: clean(owners), repos: clean(repos) }
  for (const owner of scope.owners) if (!ownerPattern.test(owner)) throw new Error(`invalid owner: ${owner}`)
  for (const repo of scope.repos) if (!repoPattern.test(repo)) throw new Error(`invalid repository: ${repo}`)
  if (scope.owners.length + scope.repos.length === 0) throw new Error('no owners or repositories configured')
  return scope
}

export function searchStrings(scope: Scope): string[] {
  return [
    ...scope.owners.map((owner) => `user:${owner} is:open archived:false`),
    ...scope.repos.map((repo) => `repo:${repo} is:open archived:false`),
  ]
}

interface Connection<T> {
  nodes?: (T | null)[] | null
}

interface SearchNode {
  __typename?: string
  number?: number
  title?: string
  url?: string
  body?: string | null
  createdAt?: string
  updatedAt?: string
  isDraft?: boolean
  reviewDecision?: string | null
  mergeable?: string | null
  repository?: { nameWithOwner?: string }
  labels?: Connection<{ name?: string }>
  assignees?: Connection<{ login?: string }>
  commits?: Connection<{ commit?: { statusCheckRollup?: { state?: string } | null } }>
}

interface SearchPage {
  search?: {
    issueCount?: number
    pageInfo?: { hasNextPage?: boolean; endCursor?: string | null }
    nodes?: (SearchNode | null)[]
  }
}

const names = <T>(connection: Connection<T> | undefined, field: keyof T): string[] =>
  (connection?.nodes ?? []).flatMap((node) => {
    const value = node?.[field]
    return typeof value === 'string' ? [value] : []
  })

function toRawItem(node: SearchNode): RawItem | null {
  const repo = node.repository?.nameWithOwner
  const kind = node.__typename === 'Issue' ? 'issue' : node.__typename === 'PullRequest' ? 'pull_request' : null
  if (!kind || !repo || !Number.isSafeInteger(node.number) || !node.url?.startsWith('https://github.com/')) return null
  const item: RawItem = {
    repo,
    number: node.number!,
    kind,
    title: node.title ?? '',
    url: node.url,
    body: node.body ?? '',
    labels: names(node.labels, 'name'),
    assignees: names(node.assignees, 'login'),
    created_at: node.createdAt ?? '',
    updated_at: node.updatedAt ?? '',
  }
  if (kind === 'pull_request') {
    item.draft = node.isDraft ?? false
    item.review_decision = node.reviewDecision ?? null
    item.mergeable = node.mergeable ?? null
    item.checks = node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? null
  }
  return item
}

/** Fetches every open issue and pull request in scope, deduplicated by `owner/repo#number`. */
export async function collectOpenItems(scope: Scope, transport: Transport): Promise<{ items: RawItem[]; warnings: string[] }> {
  const items = new Map<string, RawItem>()
  const warnings: string[] = []
  for (const q of searchStrings(scope)) {
    let after: string | null = null
    for (let page = 0; page < searchCap / 100; page++) {
      const data = (await transport(searchQuery, { q, after })) as SearchPage
      const search = data.search
      if (!search) throw new Error(`unexpected GitHub response for "${q}"`)
      if (page === 0 && (search.issueCount ?? 0) > searchCap) {
        warnings.push(`"${q}" matches ${search.issueCount} items; GitHub search returns only the first ${searchCap}`)
      }
      for (const node of search.nodes ?? []) {
        const item = node ? toRawItem(node) : null
        if (item) items.set(`${item.repo}#${item.number}`.toLowerCase(), item)
      }
      if (!search.pageInfo?.hasNextPage || !search.pageInfo.endCursor) break
      after = search.pageInfo.endCursor
    }
  }
  return { items: [...items.values()], warnings }
}

/** Transport that calls GitHub. The token is sent only in the Authorization header and never logged. */
export function githubTransport(token: string, fetchImpl: typeof fetch = fetch): Transport {
  return async (query, variables) => {
    const response = await fetchImpl('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'user-agent': 'knitweb-control-plane-backlog',
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(30_000),
    })
    if (!response.ok) throw new Error(`GitHub GraphQL request failed with HTTP ${response.status}`)
    const payload = (await response.json()) as { data?: unknown; errors?: { message?: string }[] }
    if (payload.errors?.length) {
      throw new Error(`GitHub GraphQL error: ${payload.errors.map((error) => error.message ?? 'unknown').join('; ')}`)
    }
    return payload.data
  }
}

/** A replay file: the scope, a fixed generation time and one response per (query string, cursor). */
export interface Fixture {
  generated_at: string
  scope: Scope
  responses: { q: string; after: string | null; data: unknown }[]
}

/** Transport that answers from a fixture and fails on any request the fixture does not hold. */
export function fixtureTransport(fixture: Fixture): Transport {
  return async (_query, variables) => {
    const response = fixture.responses.find((entry) => entry.q === variables.q && entry.after === (variables.after ?? null))
    if (!response) throw new Error(`fixture has no response for q="${String(variables.q)}" after=${String(variables.after)}`)
    return response.data
  }
}

export async function generateBacklog(scope: Scope, transport: Transport, generatedAt: string): Promise<Backlog> {
  const { items, warnings } = await collectOpenItems(scope, transport)
  return buildBacklog(items, scope, generatedAt, warnings)
}

export async function writeBacklog(backlog: Backlog, directory: string): Promise<string[]> {
  await mkdir(directory, { recursive: true })
  const files = [join(directory, 'backlog.json'), join(directory, 'backlog.md')]
  await writeFile(files[0]!, `${JSON.stringify(backlog, null, 2)}\n`)
  await writeFile(files[1]!, renderMarkdown(backlog))
  return files
}

const list = (value: string | undefined) => (value ?? '').split(',').filter((entry) => entry.trim() !== '')

async function main(argv: string[], env: NodeJS.ProcessEnv): Promise<number> {
  const owners = list(env.BACKLOG_OWNERS)
  const repos = list(env.BACKLOG_REPOS)
  let out = 'data/backlog'
  let fixturePath: string | undefined
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index]
    const value = argv[index + 1]
    if (value === undefined || !['--owner', '--repo', '--out', '--fixture'].includes(flag ?? '')) {
      console.error('usage: npm run backlog -- [--owner ORG]... [--repo OWNER/NAME]... [--out DIR] [--fixture FILE]')
      return 2
    }
    if (flag === '--owner') owners.push(value)
    else if (flag === '--repo') repos.push(value)
    else if (flag === '--out') out = value
    else fixturePath = value
    index++
  }

  let backlog: Backlog
  if (fixturePath) {
    const fixture = JSON.parse(await readFile(fixturePath, 'utf8')) as Fixture
    const scope = parseScope(fixture.scope.owners, fixture.scope.repos)
    backlog = await generateBacklog(scope, fixtureTransport(fixture), fixture.generated_at)
  } else {
    const token = env.GITHUB_TOKEN || env.GH_TOKEN
    if (!token) {
      console.error('GITHUB_TOKEN or GH_TOKEN must be set (a read-only token is enough)')
      return 2
    }
    const scope = parseScope(owners, repos)
    backlog = await generateBacklog(scope, githubTransport(token), new Date().toISOString())
  }
  const files = await writeBacklog(backlog, out)
  const totals = backlog.totals
  console.log(
    `${totals.items} items (${totals.issues} issues, ${totals.pull_requests} pull requests) in ${totals.repositories} repositories, ` +
      `${totals.edges} edges (${totals.cross_repo_edges} cross-repo); now ${totals.now}, blocked ${totals.blocked}, ` +
      `waiting for evidence ${totals.waiting_for_evidence}, security ${totals.security}, ready for release ${totals.ready_for_release}, ` +
      `items with gaps ${totals.items_with_gaps}`,
  )
  for (const warning of backlog.warnings) console.warn(`warning: ${warning}`)
  console.log(`wrote ${files.join(', ')}`)
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main(process.argv.slice(2), process.env)
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'backlog generation failed')
    process.exitCode = 1
  }
}
