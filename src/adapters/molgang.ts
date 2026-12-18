/**
 * Molgang contract (`knitweb.control.adapter.molgang/v1`), read-only: the engine manifests
 * that Molgang publishes. It describes only what the control plane consumes from a published
 * release (engine, version, release state, source commit and artifact digests). A real
 * adapter reads the published manifest or release artifacts, never Molgang's source tree.
 */
import { AdapterError, type AdapterErrorCode, type AdapterInfo, contractIds, type Observation } from './contract.js'

export const MOLGANG_CONTRACT = contractIds.molgang

export interface EngineArtifact {
  name: string
  sha256: string
  size_bytes: number
}

export interface EngineManifest {
  schema: typeof MOLGANG_CONTRACT
  kind: 'engine_manifest'
  engine: string
  version: string
  status: 'published' | 'yanked'
  published_at: string
  source: { uri: string; commit_sha: string }
  artifacts: EngineArtifact[]
}

export interface EngineManifestList {
  schema: typeof MOLGANG_CONTRACT
  kind: 'engine_manifest_list'
  manifests: EngineManifest[]
}

export interface MolgangReader {
  info(): AdapterInfo
  /** Every published or yanked manifest, sorted by engine and then version. */
  listManifests(): Promise<EngineManifestList>
  /** Throws `not_found` for an unknown engine version. */
  getManifest(engine: string, version: string): Promise<EngineManifest>
}

export function molgangObservations(message: EngineManifest | EngineManifestList): Observation[] {
  const manifests = message.kind === 'engine_manifest_list' ? message.manifests : [message]
  return manifests.map((manifest) => ({
    type: 'molgang.manifest.updated',
    subject: { kind: 'molgang.engine', id: `${manifest.engine}@${manifest.version}` },
    idempotency_key: `molgang:${manifest.engine}@${manifest.version}:${manifest.status}:${manifest.source.commit_sha}`,
    occurred_at: manifest.published_at,
    provenance: [{ uri: manifest.source.uri, sha: manifest.source.commit_sha }],
    payload: manifest,
  }))
}

/** In-memory Molgang manifest source, seeded with manifests. */
export class InMemoryMolgang implements MolgangReader {
  private failure: AdapterError | undefined

  constructor(
    private readonly manifests: EngineManifest[],
    private readonly baseUri = 'memory://molgang',
  ) {}

  info(): AdapterInfo {
    return { system: 'molgang', contract: MOLGANG_CONTRACT, base_uri: this.baseUri }
  }

  failNext(code: AdapterErrorCode): void {
    this.failure = new AdapterError(code, `injected ${code}`)
  }

  private check(): void {
    const failure = this.failure
    this.failure = undefined
    if (failure) throw failure
  }

  async listManifests(): Promise<EngineManifestList> {
    this.check()
    const manifests = [...this.manifests].sort(
      (a, b) => a.engine.localeCompare(b.engine) || a.version.localeCompare(b.version, 'en', { numeric: true }),
    )
    return { schema: MOLGANG_CONTRACT, kind: 'engine_manifest_list', manifests: structuredClone(manifests) }
  }

  async getManifest(engine: string, version: string): Promise<EngineManifest> {
    this.check()
    const manifest = this.manifests.find((item) => item.engine === engine && item.version === version)
    if (!manifest) throw new AdapterError('not_found', 'unknown engine version')
    return structuredClone(manifest)
  }
}
