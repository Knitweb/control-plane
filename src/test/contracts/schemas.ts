/**
 * Loads the JSON Schemas in `schemas/` with Ajv (a dev dependency: this runs in tests and in
 * `npm run contracts:check`, never in the service). Messages are routed by their `schema` field;
 * the `discriminator` keyword keeps errors to the branch named by `kind` (or a record's `class`).
 */
import { readFileSync } from 'node:fs'
import { Ajv2020, type ErrorObject, type ValidateFunction } from 'ajv/dist/2020.js'
import { contractIds } from '../../adapters/contract.js'

export const repoRoot = new URL('../../../', import.meta.url)

const files = {
  'knitweb.control.event/v1': 'schemas/control-event.v1.schema.json',
  [contractIds.agent]: 'schemas/adapters/agent.v1.schema.json',
  [contractIds.molgang]: 'schemas/adapters/molgang.v1.schema.json',
  [contractIds.numerai]: 'schemas/adapters/numerai.v1.schema.json',
  [contractIds.knowledge]: 'schemas/adapters/knowledge.v1.schema.json',
  [contractIds.pulse]: 'schemas/adapters/pulse.v1.schema.json',
} as const

export type SchemaId = keyof typeof files
export const schemaFiles: Record<SchemaId, string> = files

const ajv = new Ajv2020({ strict: true, strictRequired: false, allErrors: true, discriminator: true })
const validators = new Map<string, ValidateFunction>()
for (const [id, file] of Object.entries(files)) {
  validators.set(id, ajv.compile(JSON.parse(readFileSync(new URL(file, repoRoot), 'utf8')) as object))
}

function describeErrors(errors: ErrorObject[] | null | undefined): string {
  return (errors ?? []).map((error) => `${error.instancePath || '/'} ${error.message ?? 'invalid'}`).join('; ')
}

/** Validates a message against the schema named by its own `schema` field. */
export function validateMessage(message: unknown): { ok: boolean; schema: string; errors: string } {
  const schema = typeof message === 'object' && message !== null ? (message as { schema?: unknown }).schema : undefined
  const validate = typeof schema === 'string' ? validators.get(schema) : undefined
  if (!validate) return { ok: false, schema: String(schema), errors: 'unknown schema id' }
  const ok = validate(message)
  return { ok, schema: schema as string, errors: ok ? '' : describeErrors(validate.errors) }
}

export function validatorFor(id: SchemaId): (value: unknown) => boolean {
  const validate = validators.get(id)
  if (!validate) throw new Error(`no schema ${id}`)
  return (value) => validate(value)
}

export function assertValid(message: unknown): void {
  const result = validateMessage(message)
  if (!result.ok) throw new Error(`${result.schema}: ${result.errors}\n${JSON.stringify(message)}`)
}
