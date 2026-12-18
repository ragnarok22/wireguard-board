import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, ApiError, serverQueryKey } from '@/lib/api-client'
import { accessVerified, matchesPskChange } from '@/lib/api-protocol'
import type {
  AccessAction,
  OperationResponse,
  Peer,
  PeerChange,
  ServerConnection,
} from '@/lib/api-types'

export const peerQueryKey = (server: ServerConnection, id: string) =>
  [...serverQueryKey(server), 'peer', id] as const

// PSK and access changes are verified by reading the peer. Keep only the
// intended change in the session, never the PSK preparation.
export type PendingPeerChange = {
  id: string
  address: string
  retryAfterMs: number
} & ({ action: 'psk'; enabled: boolean } | { action: AccessAction })

const changesKey = (server: ServerConnection) =>
  [...serverQueryKey(server), 'pending-peer-changes'] as const

function useSessionList<T>(queryKey: readonly string[]) {
  return useQuery({
    queryKey,
    queryFn: (): T[] => [],
    initialData: [],
    enabled: false,
    gcTime: Infinity,
  }).data
}

export function usePendingPeerChanges(server: ServerConnection) {
  return useSessionList<PendingPeerChange>(changesKey(server))
}

export function clearPendingPeerChange(
  client: QueryClient,
  server: ServerConnection,
  id: string,
) {
  client.setQueryData<PendingPeerChange[]>(changesKey(server), (current) =>
    current?.filter((item) => item.id !== id),
  )
}

export async function updateCachedPeer(
  client: QueryClient,
  server: ServerConnection,
  peer: Peer,
) {
  const queryKey = peerQueryKey(server, peer.id)
  await client.cancelQueries({ queryKey, exact: true })
  client.setQueryData(queryKey, peer)
  refreshInventory(client, server)
}

export async function recordPeerChange(
  client: QueryClient,
  server: ServerConnection,
  { action, peer, retryAfterMs }: PeerChange,
) {
  await updateCachedPeer(client, server, peer)
  if (action === 'psk')
    client.removeQueries({
      queryKey: [...serverQueryKey(server), 'config-template', peer.id],
    })
  if (!peer.applied) {
    const target =
      action === 'psk'
        ? ({ action, enabled: peer.psk_enabled } as const)
        : { action }
    client.setQueryData<PendingPeerChange[]>(
      changesKey(server),
      (current = []) => [
        ...current.filter(({ id }) => id !== peer.id),
        {
          id: peer.id,
          address: peer.address,
          ...target,
          retryAfterMs,
        },
      ],
    )
  } else clearPendingPeerChange(client, server, peer.id)
}

export function usePeerProgress(
  server: ServerConnection,
  change: PendingPeerChange,
) {
  const client = useQueryClient()
  const { id, retryAfterMs } = change
  function finish() {
    clearPendingPeerChange(client, server, id)
    refreshInventory(client, server)
  }
  return useQuery({
    queryKey: peerQueryKey(server, id),
    queryFn: async ({ signal }) => {
      try {
        const peer = await api.peer(server, id, signal)
        const verified =
          change.action === 'psk'
            ? peer.applied && matchesPskChange(peer, id, change.enabled)
            : accessVerified(peer, change.action)
        if (peer.state === 'deleting' || verified) finish()
        return peer
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) finish()
        throw error
      }
    },
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchInterval: retryAfterMs,
    retry: false,
  })
}

export function refreshInventory(
  client: QueryClient,
  server: ServerConnection,
) {
  for (const name of ['peers', 'server-info', 'readiness', 'vpn-stats'])
    void client.invalidateQueries({
      queryKey: [...serverQueryKey(server), name],
    })
}

export function trackOperation(
  client: QueryClient,
  server: ServerConnection,
  result: OperationResponse,
) {
  const key = [...serverQueryKey(server), 'tracked-operations']
  client.setQueryData<OperationResponse[]>(key, (current = []) => [
    ...current.filter((item) => item.operation.id !== result.operation.id),
    result,
  ])
  refreshInventory(client, server)
}

export function useTrackedOperations(server: ServerConnection) {
  return useSessionList<OperationResponse>([
    ...serverQueryKey(server),
    'tracked-operations',
  ])
}

export function useOperation(
  server: ServerConnection,
  initial?: OperationResponse,
) {
  const client = useQueryClient()
  return useQuery({
    queryKey: [...serverQueryKey(server), 'operation', initial?.operation.id],
    queryFn: async ({ signal }) => {
      const result = await api.operation(server, initial!.operation.id, signal)
      if (result.operation.status !== 'pending')
        refreshInventory(client, server)
      return result
    },
    initialData: initial,
    staleTime: initial?.retryAfterMs ?? 5000,
    enabled: (query) =>
      !!initial &&
      (query.state.data?.operation.status ?? initial.operation.status) ===
        'pending',
    gcTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchInterval: (query) =>
      query.state.data?.operation.status === 'pending'
        ? query.state.data.retryAfterMs
        : false,
    retry: false,
  })
}
