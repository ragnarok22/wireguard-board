import { compareVersions } from '../../shared/releases.ts'
import type { AccessAction, Peer } from './api-types.ts'

export function apiCapabilities(version?: string) {
  // This release candidate was published before the 0.9–0.11 series.
  const known = version && !/^v?1\.0\.0-rc\.1(?:\+|$)/.test(version)
  const supports = (minimum: string) =>
    !!known && (compareVersions(version, minimum) ?? -1) >= 0
  return {
    psk: supports('0.10.0'),
    peerStats: supports('0.11.0'),
    peerManagement: supports('0.11.1'),
  }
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

export function accessVerified(peer: Peer, action: AccessAction) {
  return (
    peer.applied &&
    (action === 'suspend'
      ? peer.state === 'suspended' && peer.observation === null
      : peer.state === 'active')
  )
}

export function matchesAccessResponse(
  peer: Peer,
  id: string,
  action: AccessAction,
  status: number,
) {
  if (peer.id !== id) return false
  if (status === 200) return accessVerified(peer, action)
  // A repeated action can return the target state while drift is being repaired.
  return (
    status === 202 &&
    !peer.applied &&
    (action === 'suspend'
      ? peer.state === 'suspending' || peer.state === 'suspended'
      : peer.state === 'resuming' || peer.state === 'active')
  )
}

export function pskChangeRequest(preparationId: string | null): RequestInit {
  return preparationId === null
    ? { method: 'DELETE' }
    : { method: 'PUT', body: JSON.stringify({ preparation_id: preparationId }) }
}
