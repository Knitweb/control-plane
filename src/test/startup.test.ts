import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const serverPath = fileURLToPath(new URL('../server.js', import.meta.url))

function start(env: Record<string, string>) {
  // Port 0: should the check ever be missing, the server would listen; the timeout then ends it.
  return spawnSync(process.execPath, [serverPath], {
    env: { PATH: process.env.PATH ?? '', CONTROL_PLANE_PORT: '0', ...env },
    encoding: 'utf8',
    timeout: 5_000,
  })
}

test('server refuses to start without secrets', () => {
  const result = start({})
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /GITHUB_WEBHOOK_SECRET, CONTROL_PLANE_ADMIN_TOKEN/)
})

test('server refuses to start with an empty secret', () => {
  const result = start({ GITHUB_WEBHOOK_SECRET: 'set', CONTROL_PLANE_ADMIN_TOKEN: '' })
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /CONTROL_PLANE_ADMIN_TOKEN/)
  assert.doesNotMatch(result.stderr, /GITHUB_WEBHOOK_SECRET/)
})
