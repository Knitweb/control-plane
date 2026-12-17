import { createHmac, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'

const MAX_BODY_BYTES = 1_048_576
const MAX_RATE_LIMIT_ENTRIES = 10_000

export function readBearerToken(header: string | undefined): string | undefined {
  if (!header?.startsWith('Bearer ')) return undefined
  const token = header.slice('Bearer '.length).trim()
  return token.length > 0 ? token : undefined
}

export function safeEqual(left: string | undefined, right: string | undefined): boolean {
  if (!left || !right) return false
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function verifyGithubSignature(
  body: Buffer,
  signature: string | undefined,
  secret: string | undefined,
): boolean {
  if (!secret || !signature || !signature.startsWith('sha256=')) return false
  const expected = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
  return safeEqual(signature, expected)
}

export function bodyWithinLimit(contentLength: string | undefined): boolean {
  if (!contentLength) return true
  const length = Number(contentLength)
  return Number.isSafeInteger(length) && length >= 0 && length <= MAX_BODY_BYTES
}

/**
 * Lowercases a host and strips an optional port, so `Host` headers and allowlist
 * entries compare equal whether or not either side carries a port. Bracketed IPv6
 * (`[::1]:8787`) and bare IPv6 (`::1`) both normalise to `::1`. Returns undefined
 * for values that are not a plausible host.
 */
export function normalizeHost(value: string | undefined): string | undefined {
  const host = value?.trim().toLowerCase()
  if (!host) return undefined
  if (host.startsWith('[')) {
    const match = /^\[([0-9a-f:.]+)\](?::\d+)?$/.exec(host)
    return match?.[1]
  }
  const colons = host.split(':').length - 1
  if (colons === 0) return host
  if (colons === 1) {
    const match = /^([^:]+):\d+$/.exec(host)
    return match?.[1]
  }
  return /^[0-9a-f:.]+$/.test(host) ? host : undefined
}

export function isTrustedHost(host: string | undefined, trustedHosts: string[]): boolean {
  const normalized = normalizeHost(host)
  if (!normalized) return false
  return trustedHosts.some((trusted) => normalizeHost(trusted) === normalized)
}

function normalizeAddress(address: string): string {
  const value = address.trim().toLowerCase()
  return value.startsWith('::ffff:') && value.includes('.') ? value.slice('::ffff:'.length) : value
}

/**
 * Picks the rate-limit key for a request. The socket peer is used unless it is a
 * configured trusted proxy; then `X-Forwarded-For` is walked from the right and the
 * first hop that is not itself a trusted proxy is used. Hops left of that are
 * client-supplied and cannot be trusted, so they are never used as the key.
 */
export function rateLimitSource(
  remoteAddress: string | undefined,
  forwardedFor: string | undefined,
  trustedProxies: string[],
): string {
  const peer = remoteAddress ? normalizeAddress(remoteAddress) : 'unknown'
  const proxies = new Set(trustedProxies.map(normalizeAddress).filter(Boolean))
  if (!proxies.has(peer) || !forwardedFor) return peer
  const hops = forwardedFor.split(',').map(normalizeAddress).filter(Boolean)
  for (let index = hops.length - 1; index >= 0; index -= 1) {
    const hop = hops[index] as string
    if (isIP(hop) === 0) return peer
    if (!proxies.has(hop)) return hop
  }
  return peer
}

/**
 * Parses a positive integer limit. Unset uses the default silently; anything else
 * that is not a positive safe integer uses the default with a warning instead of
 * yielding NaN or 0 and silently disabling the limiter.
 */
export function parseRateLimit(
  raw: string | undefined,
  fallback: number,
  warn: (message: string) => void = console.warn,
): number {
  if (raw === undefined) return fallback
  const value = /^\s*\d+\s*$/.test(raw) ? Number(raw) : Number.NaN
  if (Number.isSafeInteger(value) && value >= 1) return value
  warn(`Ignoring invalid rate limit ${JSON.stringify(raw)}; using default ${fallback}`)
  return fallback
}

export function isValidGithubDelivery(value: string | undefined): value is string {
  return value !== undefined && /^[a-zA-Z0-9][a-zA-Z0-9-]{0,99}$/.test(value)
}

/** GitHub event names are short snake_case words such as `issues` or `projects_v2_item`. */
export function isValidGithubEventName(value: string | undefined): value is string {
  return value !== undefined && /^[a-z][a-z0-9_]{0,63}$/.test(value)
}

export class FixedWindowRateLimiter {
  private readonly entries = new Map<string, { startedAt: number; count: number }>()

  constructor(private readonly maxRequests: number, private readonly windowMs: number) {}

  allow(key: string, now = Date.now()): boolean {
    const current = this.entries.get(key)
    if (!current || now - current.startedAt >= this.windowMs) {
      if (this.entries.size >= MAX_RATE_LIMIT_ENTRIES) this.entries.delete(this.entries.keys().next().value as string)
      this.entries.set(key, { startedAt: now, count: 1 })
      return true
    }
    if (current.count >= this.maxRequests) return false
    current.count += 1
    return true
  }
}

export const maxBodyBytes = MAX_BODY_BYTES
