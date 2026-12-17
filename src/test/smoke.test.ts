import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { runUnauthenticatedSmoke } from '../smoke.js'
import { TestServer } from './harness.js'

test('smoke check passes against a correctly configured control plane', async () => {
  const harness = await TestServer.start()
  try {
    const results = await runUnauthenticatedSmoke(`http://127.0.0.1:${harness.port}`, 'localhost')
    assert.equal(results.length, 5)
    for (const result of results) assert.ok(result.ok, `${result.name}: ${result.status}`)
    assert.equal(await harness.eventCount(), 0)
  } finally {
    await harness.close()
  }
})

test('smoke check fails when the Host is not trusted, so a 400 never passes as a rejection', async () => {
  const harness = await TestServer.start()
  try {
    const results = await runUnauthenticatedSmoke(`http://127.0.0.1:${harness.port}`, 'evil.example')
    assert.ok(results.every((result) => !result.ok))
  } finally {
    await harness.close()
  }
})

test('smoke check fails against a service that lets unauthenticated requests through', async () => {
  const open = createServer((_request, response) => response.end('{}'))
  await new Promise<void>((resolve) => open.listen(0, '127.0.0.1', resolve))
  try {
    const results = await runUnauthenticatedSmoke(`http://127.0.0.1:${(open.address() as AddressInfo).port}`)
    assert.deepEqual(
      results.map((result) => result.ok),
      [true, false, false, false, false],
    )
  } finally {
    open.closeAllConnections()
    await new Promise<void>((resolve) => open.close(() => resolve()))
  }
})

test('smoke check fails when nothing is listening', async () => {
  const results = await runUnauthenticatedSmoke('http://127.0.0.1:9')
  assert.ok(results.every((result) => !result.ok && result.status === 0))
})
