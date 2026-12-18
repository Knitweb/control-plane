/**
 * `npm run contracts:check [file.json ...]`: validates sample payloads against the contract
 * schemas, each message by its own `schema` field. With no arguments it checks every file in
 * `schemas/examples/`. Exits 1 when any message fails.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { repoRoot, validateMessage } from './schemas.js'

export interface SampleResult {
  file: string
  index: number
  schema: string
  kind: string
  ok: boolean
  errors: string
}

export function sampleFiles(): URL[] {
  const directory = new URL('schemas/examples/', repoRoot)
  return readdirSync(directory)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => new URL(name, directory))
}

export function checkSamples(files: URL[]): SampleResult[] {
  const results: SampleResult[] = []
  for (const file of files) {
    const messages = JSON.parse(readFileSync(file, 'utf8')) as unknown
    const name = file.href.startsWith(repoRoot.href) ? file.href.slice(repoRoot.href.length) : fileURLToPath(file)
    if (!Array.isArray(messages)) {
      results.push({ file: name, index: -1, schema: '-', kind: '-', ok: false, errors: 'sample file must hold an array of messages' })
      continue
    }
    messages.forEach((message: unknown, index) => {
      const { ok, schema, errors } = validateMessage(message)
      const kind = String((message as { kind?: unknown })?.kind)
      results.push({ file: name, index, schema, kind, ok, errors })
    })
  }
  return results
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2)
  const results = checkSamples(args.length > 0 ? args.map((path) => pathToFileURL(path)) : sampleFiles())
  for (const result of results) {
    const where = `${result.file}#${result.index} ${result.schema} ${result.kind}`
    console.log(result.ok ? `PASS ${where}` : `FAIL ${where}: ${result.errors}`)
  }
  const failed = results.filter((result) => !result.ok).length
  console.log(`${results.length - failed} of ${results.length} sample messages valid`)
  process.exitCode = failed > 0 || results.length === 0 ? 1 : 0
}
