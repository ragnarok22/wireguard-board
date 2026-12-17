import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, ApiError, serverQueryKey } from '@/lib/api-client'
import { matchesPskChange } from '@/lib/api-protocol'
import type {
  OperationResponse,
  PskChange,
  ServerConnection,
} from '@/lib/api-types'

export const peerQueryKey = (server: ServerConnection, id: string) =>
  [...serverQueryKey(server), 'peer', id] as const

// PSK changes return a peer, not an operation ID. Only keep the desired
// state and polling interval in the session, never the preparation.
export type PendingPsk = {
  id: string
  address: string
  enabled: boolean
  retryAfterMs: number
}

const pskChangesKey = (server: ServerConnection) =>
  [...serverQueryKey(server), 'pending-psks'] as const

function useSessionList<T>(queryKey: readonly string[]) {
  return useQuery({
    queryKey,
    queryFn: (): T[] => [],
    initialData: [],
    enabled: false,
    gcTime: Infinity,
  }).data
}

export function usePendingPsks(server: ServerConnection) {
  return useSessionList<PendingPsk>(pskChangesKey(server))
}

export function clearPendingPsk(
  client: QueryClient,
  server: ServerConnection,
  id: string,
) {
  client.setQueryData<PendingPsk[]>(pskChangesKey(server), (current) =>
    current?.filter((item) => item.id !== id),
  )
}

export async function recordPskChange(
  client: QueryClient,
  server: ServerConnection,
  { peer, retryAfterMs }: PskChange,
) {
  const queryKey = peerQueryKey(server, peer.id)
  await client.cancelQueries({ queryKey, exact: true })
  client.setQueryData(queryKey, peer)
  client.removeQueries({
    queryKey: [...serverQueryKey(server), 'config-template', peer.id],
  })
  if (!peer.applied) {
    client.setQueryData<PendingPsk[]>(pskChangesKey(server), (current = []) => [
      ...current.filter(({ id }) => id !== peer.id),
      {
        id: peer.id,
        address: peer.address,
        enabled: peer.psk_enabled,
        retryAfterMs,
      },
    ])
  } else clearPendingPsk(client, server, peer.id)
  refreshInventory(client, server)
}

export function usePskProgress(server: ServerConnection, change: PendingPsk) {
  const client = useQueryClient()
  const { id, enabled, retryAfterMs } = change
  function finish() {
    clearPendingPsk(client, server, id)
    refreshInventory(client, server)
  }
  return useQuery({
    queryKey: peerQueryKey(server, id),
    queryFn: async ({ signal }) => {
      try {
        const peer = await api.peer(server, id, signal)
        if (
          peer.state === 'deleting' ||
          (peer.applied && matchesPskChange(peer, id, enabled))
        )
          finish()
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
