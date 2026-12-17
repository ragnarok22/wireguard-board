import { compareVersions } from '../../shared/releases.ts'
import type { Peer } from './api-types.ts'

export function apiCapabilities(version?: string) {
  // This release candidate was published before the 0.9–0.11 series.
  const known = version && !/^v?1\.0\.0-rc\.1(?:\+|$)/.test(version)
  const supports = (minimum: string) =>
    !!known && (compareVersions(version, minimum) ?? -1) >= 0
  return { psk: supports('0.10.0'), peerStats: supports('0.11.0') }
}

export function retryDelay(response: Response): number {
  const raw = response.headers.get('Retry-After')
  if (!raw) return 5000
  const milliseconds = /^\d+$/.test(raw)
    ? Number(raw) * 1000
    : Date.parse(raw) - Date.now()
  // Oversized delays overflow browser timers and can cause a tight polling loop.
  return Number.isFinite(milliseconds) && milliseconds <= 2_147_483_647
    ? Math.max(1000, milliseconds)
    : 5000
}

export function matchesPskChange(peer: Peer, id: string, enabled: boolean) {
  return (
    peer.id === id && peer.state === 'active' && peer.psk_enabled === enabled
  )
}

export function pskChangeRequest(preparationId: string | null): RequestInit {
  return preparationId === null
    ? { method: 'DELETE' }
    : { method: 'PUT', body: JSON.stringify({ preparation_id: preparationId }) }
}
