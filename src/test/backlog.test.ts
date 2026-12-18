import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildBacklog, cell, extractReferences, renderMarkdown, type Backlog, type RawItem } from '../backlog.js'
import {
  collectOpenItems,
  fixtureTransport,
  generateBacklog,
  githubTransport,
  parseScope,
  writeBacklog,
  type Fixture,
  type Transport,
} from '../backlog-github.js'

const root = new URL('../../', import.meta.url)
const fixture = JSON.parse(await readFile(new URL('src/test/fixtures/backlog-search.json', root), 'utf8')) as Fixture

async function sample(): Promise<Backlog> {
  return generateBacklog(parseScope(fixture.scope.owners, fixture.scope.repos), fixtureTransport(fixture), fixture.generated_at)
}

function countingTransport(inner: Transport): { transport: Transport; calls: unknown[] } {
  const calls: unknown[] = []
  return {
    calls,
    transport: async (query, variables) => {
      calls.push(variables)
      return inner(query, variables)
    },
  }
}

test('references: keywords, lists, cross-repo forms and URLs are normalized to owner/repo#N', () => {
  const body = [
    'Part of #9',
    'Fixes #1, #2 and other/repo#3',
    'closes Knitweb/docs#4 & #5',
    '**Depends on:** https://github.com/Knitweb/pulse/issues/12',
    'This is blocked by [#7](https://github.com/acme/web/pull/7)',
    'Refs #12',
    'Resolved #6',
  ].join('\n')
  assert.deepEqual(extractReferences('Knitweb/control-plane', body), [
    { type: 'part_of', to: 'Knitweb/control-plane#9' },
    { type: 'fixes', to: 'Knitweb/control-plane#1' },
    { type: 'fixes', to: 'Knitweb/control-plane#2' },
    { type: 'fixes', to: 'other/repo#3' },
    { type: 'fixes', to: 'Knitweb/docs#4' },
    { type: 'fixes', to: 'Knitweb/control-plane#5' },
    { type: 'depends_on', to: 'Knitweb/pulse#12' },
    { type: 'blocked_by', to: 'acme/web#7' },
    { type: 'refs', to: 'Knitweb/control-plane#12' },
    { type: 'fixes', to: 'Knitweb/control-plane#6' },
  ])
})

test('references in code, inline code, quotes and HTML comments are ignored', () => {
  const body = ['```', 'depends on #1', '```', 'Use `blocked by #2` to declare it.', '> Fixes #3', '<!-- Part of #4 -->', 'prefix#5 fixture #6', '<!-- unclosed comment, Fixes #8'].join('\n')
  assert.deepEqual(extractReferences('o/r', body), [])
})

test('scope accepts only plain owner and repository names', () => {
  assert.deepEqual(parseScope([' Knitweb ', 'Knitweb'], ['febuz/numerai_signal']), {
    owners: ['Knitweb'],
    repos: ['febuz/numerai_signal'],
  })
  assert.throws(() => parseScope(['Knitweb is:closed'], []), /invalid owner/)
  assert.throws(() => parseScope([], ['a/b repo:c/d']), /invalid repository/)
  assert.throws(() => parseScope([], []), /no owners or repositories/)
})

test('collection follows pagination, skips inaccessible nodes and deduplicates overlapping results', async () => {
  const { transport, calls } = countingTransport(fixtureTransport(fixture))
  const { items, warnings } = await collectOpenItems(parseScope(fixture.scope.owners, fixture.scope.repos), transport)
  assert.equal(calls.length, 3)
  assert.equal(items.length, 13)
  assert.equal(new Set(items.map((item) => `${item.repo}#${item.number}`)).size, 13)
  assert.deepEqual(warnings, [])
})

test('collection warns when a search is larger than the 1000 results GitHub returns', async () => {
  const transport: Transport = async () => ({ search: { issueCount: 1500, pageInfo: { hasNextPage: false }, nodes: [] } })
  const { warnings } = await collectOpenItems(parseScope(['big-org'], []), transport)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0] ?? '', /1500/)
})

test('views follow their rules on the fixture backlog', async () => {
  const backlog = await sample()
  assert.deepEqual(backlog.views, {
    now: ['example-org/api#1'],
    blocked: ['example-org/api#2', 'example-org/web#4', 'example-org/web#9', 'example-user/tools#2'],
    waiting_for_evidence: ['example-org/api#3', 'example-org/api#8'],
    security: ['example-org/api#1', 'example-org/web#6', 'example-org/web#12'],
    ready_for_release: ['example-org/web#6', 'example-org/web#11'],
  })
  const item = (key: string) => backlog.items.find((entry) => entry.key === key)!
  // Blocking: an open dependency, the label, and the reverse "Blocks" form; closed and unknown targets do not block.
  assert.deepEqual(item('example-org/api#2').blocked_by, ['example-org/api#1'])
  assert.deepEqual(item('example-org/web#4').blocked_by, ['label:status:blocked'])
  assert.deepEqual(item('example-org/web#9').blocked_by, ['example-org/web#4'])
  assert.deepEqual(item('example-org/api#3').blocked_by, [])
  // Evidence comes from a linked pull request's Evidence section; a Tests section is not evidence.
  assert.deepEqual(item('example-org/api#1').evidence.supplied_by, ['example-org/web#6'])
  assert.equal(item('example-org/api#8').evidence.required, true)
  assert.deepEqual(item('example-org/api#8').evidence.supplied_by, [])
  // Not ready: failing checks, a merge conflict, a draft.
  for (const key of ['example-org/web#9', 'example-org/web#12', 'example-org/api#7']) {
    assert.ok(!backlog.views.ready_for_release.includes(key), key)
  }
})

test('edges carry type, cross-repo flag and target state', async () => {
  const backlog = await sample()
  const edge = (from: string, to: string) => backlog.edges.find((entry) => entry.from === from && entry.to === to)
  assert.deepEqual(edge('example-user/tools#2', 'example-org/api#2'), {
    from: 'example-user/tools#2',
    to: 'example-org/api#2',
    type: 'depends_on',
    cross_repo: true,
    target: 'open',
  })
  assert.equal(edge('example-org/api#2', 'example-org/web#5')?.target, 'closed_or_missing')
  assert.equal(edge('example-user/tools#2', 'other-org/infra#7')?.target, 'out_of_scope')
  assert.equal(edge('example-org/web#9', 'example-org/web#4')?.type, 'blocked_by')
  assert.equal(backlog.edges.filter((entry) => entry.from === 'example-user/tools#5').length, 0)
})

test('every item keeps its GitHub number and shows owner, priority, dependencies, criteria and evidence', async () => {
  const backlog = await sample()
  for (const item of backlog.items) {
    assert.equal(item.key, `${item.repo}#${item.number}`)
    assert.ok(item.url.endsWith(`/${item.number}`), item.key)
    for (const field of ['owners', 'priority', 'dependencies', 'acceptance_criteria', 'evidence'] as const) {
      assert.ok(field in item, `${item.key}: ${field}`)
    }
  }
  assert.deepEqual(backlog.gaps, [
    { key: 'example-org/api#3', missing: ['owner'] },
    { key: 'example-org/api#10', missing: ['acceptance_criteria'] },
    { key: 'example-user/tools#2', missing: ['owner', 'priority'] },
    { key: 'example-user/tools#5', missing: ['owner', 'priority', 'acceptance_criteria'] },
  ])
  assert.deepEqual(Object.keys(backlog.groups.by_label).filter((prefix) => ['priority', 'area', 'epic'].includes(prefix)).sort(), [
    'area',
    'epic',
    'priority',
  ])
})

test('the committed sample is exactly what the fixture produces', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'backlog-'))
  try {
    await writeBacklog(await sample(), directory)
    for (const name of ['backlog.json', 'backlog.md']) {
      const expected = await readFile(new URL(`docs/examples/backlog/${name}`, root), 'utf8')
      assert.equal(await readFile(join(directory, name), 'utf8'), expected, `${name} is stale: run npm run backlog:sample`)
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('untrusted titles are escaped in the Markdown view', () => {
  assert.equal(cell('a | b <script> @someone\nnext'), 'a \\| b &lt;script&gt; @&#8203;someone next')
  // A backslash before a pipe must not unescape it and split the table cell.
  assert.equal(cell('x \\| y'), 'x \\\\\\| y')
  const item: RawItem = {
    repo: 'o/r',
    number: 1,
    kind: 'issue',
    title: '<img src=x> | @team',
    url: 'https://github.com/o/r/issues/1',
    body: '',
    labels: ['priority:P0'],
    assignees: [],
    created_at: '',
    updated_at: '',
  }
  const markdown = renderMarkdown(buildBacklog([item], { owners: ['o'], repos: [] }, 'now'))
  assert.ok(!markdown.includes('<img'))
  assert.ok(!markdown.includes('@team'))
})

test('the GitHub transport sends the token only as a bearer header and never echoes it in errors', async () => {
  const token = 'ghp_example_token_value'
  const seen: { url: string; authorization: string | null }[] = []
  const reply = (status: number, body: unknown): typeof fetch =>
    (async (url: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(url), authorization: new Headers(init?.headers).get('authorization') })
      return new Response(JSON.stringify(body), { status })
    }) as typeof fetch
  const data = await githubTransport(token, reply(200, { data: { search: {} } }))('query', { q: 'x' })
  assert.deepEqual(data, { search: {} })
  assert.deepEqual(seen[0], { url: 'https://api.github.com/graphql', authorization: `Bearer ${token}` })
  for (const failing of [reply(401, {}), reply(200, { errors: [{ message: 'Bad credentials' }] })]) {
    await assert.rejects(githubTransport(token, failing)('query', {}), (error: Error) => !error.message.includes(token))
  }
})

test('the CLI refuses to run without a token and makes no request', () => {
  const cli = fileURLToPath(new URL('dist/backlog-github.js', root))
  const result = spawnSync(process.execPath, [cli, '--owner', 'example-org'], {
    env: { PATH: process.env.PATH ?? '' },
    encoding: 'utf8',
  })
  assert.equal(result.status, 2)
  assert.match(result.stderr, /GITHUB_TOKEN or GH_TOKEN/)
})
