import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import {
  bodyWithinLimit,
  FixedWindowRateLimiter,
  isTrustedHost,
  isValidGithubDelivery,
  isValidGithubEventName,
  maxBodyBytes,
  rateLimitSource,
  readBearerToken,
  safeEqual,
  verifyGithubSignature,
} from './security.js'
import type { EventStore } from './types.js'
import { normalizeGithubWebhook } from './webhook.js'

export const RATE_LIMIT_WINDOW_MS = 60_000

export interface ControlPlaneConfig {
  webhookSecret: string | undefined
  adminToken: string | undefined
  outbox: EventStore
  trustedHosts: string[]
  trustedProxies: string[]
  /** Unauthenticated webhook requests allowed per source per window. */
  webhookFailureLimit: number
}

class PayloadTooLargeError extends Error {
  constructor() {
    super('payload too large')
  }
}

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

function headers(response: ServerResponse): void {
  response.setHeader('Content-Type', 'application/json; charset=utf-8')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('X-Frame-Options', 'DENY')
  response.setHeader('Referrer-Policy', 'no-referrer')
}

function send(response: ServerResponse, status: number, body: unknown): void {
  headers(response)
  response.statusCode = status
  response.end(JSON.stringify(body))
}

async function readBody(request: IncomingMessage): Promise<Buffer> {
  if (!bodyWithinLimit(headerValue(request.headers['content-length']))) throw new PayloadTooLargeError()
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > maxBodyBytes) throw new PayloadTooLargeError()
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

export function createControlPlaneServer(config: ControlPlaneConfig): Server {
  const { outbox } = config
  // Only requests that fail authentication consume this budget; a correctly signed
  // delivery is never rejected by it, even when its source is over budget.
  const webhookFailures = new FixedWindowRateLimiter(config.webhookFailureLimit, RATE_LIMIT_WINDOW_MS)

  function rejectUnauthenticated(response: ServerResponse, source: string, status: number, error: string): void {
    if (!webhookFailures.allow(source)) {
      response.setHeader('Retry-After', String(Math.ceil(RATE_LIMIT_WINDOW_MS / 1000)))
      response.setHeader('Connection', 'close')
      send(response, 429, { error: 'rate limit exceeded' })
      return
    }
    send(response, status, { error })
  }

  return createServer(async (request, response) => {
    try {
      const method = request.method ?? 'GET'

      if (!isTrustedHost(headerValue(request.headers.host), config.trustedHosts)) {
        send(response, 400, { error: 'untrusted host' })
        return
      }

      let url: URL
      try {
        // Fixed base: the request target is parsed without trusting the Host header.
        url = new URL(request.url ?? '/', 'http://localhost')
      } catch {
        send(response, 400, { error: 'bad request' })
        return
      }

      if (method === 'GET' && url.pathname === '/health') {
        send(response, 200, { ok: true, service: 'control-plane', events: await outbox.size() })
        return
      }

      if (method === 'GET' && url.pathname === '/api/events') {
        if (!config.adminToken || !safeEqual(readBearerToken(request.headers.authorization), config.adminToken)) {
          send(response, 401, { error: 'unauthorized' })
          return
        }
        const rawLimit = Number(url.searchParams.get('limit') ?? 50)
        const limit = Number.isSafeInteger(rawLimit) ? Math.min(Math.max(rawLimit, 1), 100) : 50
        send(response, 200, { events: await outbox.recent(limit) })
        return
      }

      if (method === 'POST' && url.pathname === '/webhooks/github') {
        const source = rateLimitSource(
          request.socket.remoteAddress,
          headerValue(request.headers['x-forwarded-for']),
          config.trustedProxies,
        )
        let body: Buffer
        try {
          body = await readBody(request)
        } catch (error: unknown) {
          if (error instanceof PayloadTooLargeError) {
            rejectUnauthenticated(response, source, 413, error.message)
            return
          }
          throw error
        }
        if (!verifyGithubSignature(body, headerValue(request.headers['x-hub-signature-256']), config.webhookSecret)) {
          rejectUnauthenticated(response, source, 401, 'invalid signature')
          return
        }
        if (!headerValue(request.headers['content-type'])?.startsWith('application/json')) {
          send(response, 415, { error: 'application/json required' })
          return
        }
        const receivedAt = new Date()
        let payload: unknown
        try {
          payload = JSON.parse(body.toString('utf8'))
        } catch {
          send(response, 400, { error: 'invalid JSON' })
          return
        }
        if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
          send(response, 400, { error: 'JSON object required' })
          return
        }
        const eventName = headerValue(request.headers['x-github-event'])
        if (!isValidGithubEventName(eventName)) {
          send(response, 400, { error: 'valid GitHub event name required' })
          return
        }
        const deliveryId = headerValue(request.headers['x-github-delivery'])
        if (!isValidGithubDelivery(deliveryId)) {
          send(response, 400, { error: 'valid GitHub delivery id required' })
          return
        }
        const event = normalizeGithubWebhook(eventName, deliveryId, payload, receivedAt)
        const result = await outbox.append(event)
        send(response, result.accepted ? 202 : 200, {
          accepted: result.accepted,
          status: result.accepted ? 'accepted' : 'duplicate',
          event_id: result.event_id,
          replay_count: result.replay_count,
        })
        return
      }

      send(response, 404, { error: 'not found' })
    } catch {
      send(response, 500, { error: 'internal error' })
    }
  })
}
