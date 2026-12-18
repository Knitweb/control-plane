import { createControlPlaneServer } from './app.js'
import { JsonlOutbox } from './outbox.js'
import { parseRateLimit } from './security.js'

function list(value: string | undefined, fallback: string): string[] {
  return (value ?? fallback)
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

// No default credentials: refuse to start rather than run with a missing secret.
const missing = ['GITHUB_WEBHOOK_SECRET', 'CONTROL_PLANE_ADMIN_TOKEN'].filter((name) => !process.env[name])
if (missing.length > 0) {
  console.error(`control-plane: missing required environment variable(s): ${missing.join(', ')}`)
  process.exit(1)
}

const host = process.env.CONTROL_PLANE_HOST ?? '127.0.0.1'
const port = Number(process.env.CONTROL_PLANE_PORT ?? 8787)

const server = createControlPlaneServer({
  webhookSecret: process.env.GITHUB_WEBHOOK_SECRET,
  adminToken: process.env.CONTROL_PLANE_ADMIN_TOKEN,
  outbox: new JsonlOutbox(process.env.CONTROL_PLANE_OUTBOX_PATH ?? './data/outbox.jsonl'),
  trustedHosts: list(process.env.CONTROL_PLANE_TRUSTED_HOSTS, '127.0.0.1,localhost'),
  trustedProxies: list(process.env.CONTROL_PLANE_TRUSTED_PROXIES, ''),
  webhookFailureLimit: parseRateLimit(process.env.CONTROL_PLANE_WEBHOOK_RATE_LIMIT, 60),
})

server.listen(port, host, () => {
  console.log(`control-plane listening on ${host}:${port}`)
})
