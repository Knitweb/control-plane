/**
 * Content ids for knowledge records: CIDv1, codec dag-cbor (0x71), multihash sha2-256, as a
 * lowercase base32 string with the `b` multibase prefix (`bafyrei…`, 59 characters).
 *
 * The record is encoded with deterministic CBOR (RFC 8949 §4.2): shortest-form integers and
 * lengths, map keys sorted by their encoded bytes, no floats. Only JSON values are accepted,
 * and numbers must be safe integers, so the same record gets the same id in every language.
 */
import { createHash } from 'node:crypto'

export const CID_PATTERN = /^bafyrei[a-z2-7]{52}$/

export class CanonicalError extends Error {}

const maxDepth = 64

function head(major: number, length: number): Buffer {
  const type = major << 5
  if (length < 24) return Buffer.from([type | length])
  if (length < 0x100) return Buffer.from([type | 24, length])
  if (length < 0x10000) return Buffer.from([type | 25, length >> 8, length & 0xff])
  if (length < 0x100000000) {
    const out = Buffer.alloc(5)
    out[0] = type | 26
    out.writeUInt32BE(length, 1)
    return out
  }
  const out = Buffer.alloc(9)
  out[0] = type | 27
  out.writeBigUInt64BE(BigInt(length), 1)
  return out
}

function encode(value: unknown, depth: number): Buffer {
  if (depth > maxDepth) throw new CanonicalError('record nests too deep')
  if (value === null) return Buffer.from([0xf6])
  if (value === true) return Buffer.from([0xf5])
  if (value === false) return Buffer.from([0xf4])
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new CanonicalError('numbers must be safe integers; floats are not canonical')
    return value >= 0 ? head(0, value) : head(1, -1 - value)
  }
  if (typeof value === 'string') {
    const raw = Buffer.from(value, 'utf8')
    return Buffer.concat([head(3, raw.length), raw])
  }
  if (Array.isArray(value)) {
    return Buffer.concat([head(4, value.length), ...value.map((item) => encode(item, depth + 1))])
  }
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const pairs = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .map(([key, item]) => [encode(key, depth + 1), encode(item, depth + 1)] as const)
      .sort(([a], [b]) => Buffer.compare(a, b))
    return Buffer.concat([head(5, pairs.length), ...pairs.flat()])
  }
  throw new CanonicalError(`unsupported value of type ${typeof value}`)
}

/** Deterministic CBOR bytes of a JSON value. */
export function canonicalCbor(value: unknown): Buffer {
  return encode(value, 0)
}

const alphabet = 'abcdefghijklmnopqrstuvwxyz234567'

function base32(bytes: Buffer): string {
  let out = ''
  let bits = 0
  let buffer = 0
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += alphabet[(buffer >> (bits - 5)) & 31]
      bits -= 5
    }
    buffer &= (1 << bits) - 1
  }
  if (bits > 0) out += alphabet[(buffer << (5 - bits)) & 31]
  return out
}

/** CIDv1 (dag-cbor, sha2-256) of a JSON value. Throws `CanonicalError` on floats and non-JSON values. */
export function cid(value: unknown): string {
  const digest = createHash('sha256').update(canonicalCbor(value)).digest()
  return `b${base32(Buffer.concat([Buffer.from([0x01, 0x71, 0x12, digest.length]), digest]))}`
}
