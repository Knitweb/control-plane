import { randomBytes, randomUUID } from 'node:crypto'
import { request as httpRequest, type OutgoingHttpHeaders } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { pathToFileURL } from 'node:url'

/**
 * Deployment smoke check: proves a running control plane rejects unauthenticated access.
 * It first requires `GET /health` to answer 200, so a rejection cannot come from an
 * untrusted Host or a wrong base URL instead of from authentication.
 */

export interface SmokeResult {
  name: string
  status: number
  expected: number[]
  ok: boolean
}

interface Probe {
  name: string
  method: string
  path: string
  headers?: OutgoingHttpHeaders
  body?: string
  /** 429 counts as rejected for webhooks: unauthenticated traffic there is rate-limited. */
  expected: number[]
}

const timeoutMs = 10_000

function probes(): Probe[] {
  const body = '{}'
  const webhook: OutgoingHttpHeaders = {
    'content-type': 'application/json',
    'x-github-event': 'ping',
    'x-github-delivery': randomUUID(),
  }
  return [
    { name: 'health answers with a trusted Host', method: 'GET', path: '/health', expected: [200] },
    { name: 'events without a bearer token are rejected', method: 'GET', path: '/api/events', expected: [401] },
    {
      name: 'events with a wrong bearer token are rejected',
      method: 'GET',
      path: '/api/events',
      headers: { authorization: `Bearer ${randomBytes(32).toString('hex')}` },
      expected: [401],
    },
    {
      name: 'webhook without a signature is rejected',
      method: 'POST',
      path: '/webhooks/github',
      headers: webhook,
      body,
      expected: [401, 429],
    },
    {
      name: 'webhook with a wrong signature is rejected',
      method: 'POST',
      path: '/webhooks/github',
      headers: { ...webhook, 'x-hub-signature-256': `sha256=${randomBytes(32).toString('hex')}` },
      body,
      expected: [401, 429],
    },
  ]
}

function statusOf(base: URL, host: string, probe: Probe): Promise<number> {
  const target = new URL(base)
  target.pathname = base.pathname.replace(/\/+$/, '') + probe.path
  const send = target.protocol === 'https:' ? httpsRequest : httpRequest
  return new Promise((resolve) => {
    const req = send(
      target,
      { method: probe.method, headers: { ...probe.headers, host }, timeout: timeoutMs, agent: false },
      (res) => {
        res.resume()
        res.on('end', () => resolve(res.statusCode ?? 0))
      },
    )
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.on('error', () => resolve(0))
    req.end(probe.body)
  })
}

/** Runs every probe against `baseUrl`; `host` overrides the Host header (default: the URL's host). */
export async function runUnauthenticatedSmoke(baseUrl: string, host?: string): Promise<SmokeResult[]> {
  const base = new URL(baseUrl)
  const results: SmokeResult[] = []
  for (const probe of probes()) {
    const status = await statusOf(base, host ?? base.host, probe)
    results.push({ name: probe.name, status, expected: probe.expected, ok: probe.expected.includes(status) })
  }
  return results
}

async function main(argv: string[]): Promise<number> {
  const [baseUrl, host] = argv
  if (!baseUrl) {
    console.error('usage: npm run smoke -- <base-url> [host-header]')
    return 2
  }
  const results = await runUnauthenticatedSmoke(baseUrl, host)
  for (const result of results) {
    console.log(`${result.ok ? 'PASS' : 'FAIL'} ${result.name}: ${result.status} (expected ${result.expected.join(' or ')})`)
  }
  return results.every((result) => result.ok) ? 0 : 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2))
}
