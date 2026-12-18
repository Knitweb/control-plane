import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { TestServer } from './harness.js'

/**
 * Every route the server answers, with how it authenticates. A new route must be added here
 * with its authentication, so it cannot ship without an authorization test.
 * `/health` is the one route that is open on purpose: it is the container liveness probe and
 * returns only `ok`, the service name and the stored event count, never event content.
 */
const routes = {
  '/health': 'none',
  '/api/events': 'bearer token',
  '/webhooks/github': 'HMAC signature',
} as const

test('every route handled in app.ts is declared with its authentication', async () => {
  const source = await readFile(new URL('../app.js', import.meta.url), 'utf8')
  const found = [...source.matchAll(/pathname === '([^']+)'/g)].map((match) => match[1])
  assert.deepEqual([...found].sort(), Object.keys(routes).sort())
})

test('only GET /health answers a request without credentials', async () => {
  const server = await TestServer.start()
  try {
    for (const [path, authentication] of Object.entries(routes)) {
      for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
        const reply = await server.send(method, path)
        const accepted = reply.status >= 200 && reply.status < 300
        assert.equal(accepted, authentication === 'none' && method === 'GET', `${method} ${path} answered ${reply.status}`)
      }
    }
    const health = JSON.parse((await server.send('GET', '/health')).body) as Record<string, unknown>
    assert.deepEqual(Object.keys(health).sort(), ['events', 'ok', 'service'])
    assert.equal(await server.eventCount(), 0)
  } finally {
    await server.close()
  }
})
