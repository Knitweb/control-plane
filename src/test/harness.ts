import { createHmac } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { request, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createControlPlaneServer, type ControlPlaneConfig } from '../app.js'
import { JsonlOutbox } from '../outbox.js'

export const testSecret = 'wiring-test-secret'
export const testAdminToken = 'admin-token'
export const defaultBody = JSON.stringify({ action: 'opened', repository: { full_name: 'knitweb/example' } })

export interface Reply {
  status: number
  headers: IncomingHttpHeaders
  body: string
}

export function sign(body: string | Buffer, secret = testSecret): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
}

/** Headers of a well-formed GitHub delivery; tests delete or override entries to break it. */
export function deliveryHeaders(id: string, body: string, secret = testSecret): Record<string, string> {
  return {
    'content-type': 'application/json',
    'x-github-event': 'issues',
    'x-github-delivery': id,
    'x-hub-signature-256': sign(body, secret),
  }
}

export class TestServer {
  private constructor(
    private readonly server: Server,
    readonly port: number,
    readonly directory: string,
  ) {}

  /** Starts a server on a random local port with a fresh outbox in a temporary directory. */
  static async start(overrides: Partial<ControlPlaneConfig> = {}): Promise<TestServer> {
    const directory = await mkdtemp(join(tmpdir(), 'control-plane-test-'))
    const server = createControlPlaneServer({
      webhookSecret: testSecret,
      adminToken: testAdminToken,
      outbox: new JsonlOutbox(join(directory, 'outbox.jsonl')),
      trustedHosts: ['localhost:8787'],
      trustedProxies: ['127.0.0.1'],
      webhookFailureLimit: 1000,
      ...overrides,
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return new TestServer(server, (server.address() as AddressInfo).port, directory)
  }

  /**
   * Sends one request. A body given as an array is written chunk by chunk without a
   * Content-Length. The reply resolves even if the server answers before the upload ends.
   */
  send(method: string, path: string, headers: Record<string, string> = {}, body: string | Buffer | Buffer[] = ''): Promise<Reply> {
    return new Promise((resolve, reject) => {
      let replied = false
      const req = request(
        { host: '127.0.0.1', port: this.port, method, path, headers: { host: 'localhost', ...headers }, agent: false },
        (res) => {
          replied = true
          const chunks: Buffer[] = []
          res.on('data', (chunk: Buffer) => chunks.push(chunk))
          res.on('end', () =>
            resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }),
          )
        },
      )
      req.on('error', (error) => {
        if (!replied) reject(error)
      })
      if (Array.isArray(body)) {
        for (const chunk of body) req.write(chunk)
        req.end()
      } else {
        req.end(body)
      }
    })
  }

  /** Sends a correctly signed delivery unless `secret` or `headers` say otherwise. */
  delivery(
    id: string,
    options: { body?: string; secret?: string; headers?: Record<string, string> } = {},
  ): Promise<Reply> {
    const body = options.body ?? defaultBody
    return this.send('POST', '/webhooks/github', { ...deliveryHeaders(id, body, options.secret), ...options.headers }, body)
  }

  async eventCount(): Promise<number> {
    const reply = await this.send('GET', '/health')
    return (JSON.parse(reply.body) as { events: number }).events
  }

  async events(): Promise<Array<Record<string, unknown>>> {
    const reply = await this.send('GET', '/api/events?limit=100', { authorization: `Bearer ${testAdminToken}` })
    return (JSON.parse(reply.body) as { events: Array<Record<string, unknown>> }).events
  }

  async close(): Promise<void> {
    this.server.closeAllConnections()
    await new Promise<void>((resolve) => this.server.close(() => resolve()))
    await rm(this.directory, { recursive: true, force: true })
  }
}
