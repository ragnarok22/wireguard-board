import { useQuery } from '@tanstack/react-query'
import { api, serverQueryKey } from '@/lib/api-client'
import type { ServerConnection } from '@/lib/api-types'

export type ServerTone = 'idle' | 'ok' | 'warn'

export function useServerStatus(server: ServerConnection) {
  const health = useQuery({
    queryKey: [...serverQueryKey(server), 'readiness'],
    queryFn: ({ signal }) => api.ready(server, signal),
    enabled: !!server.token,
    refetchInterval: 30_000,
  })
  const liveness = useQuery({
    queryKey: [...serverQueryKey(server), 'liveness'],
    queryFn: ({ signal }) => api.live(server, signal),
    enabled: !!server.token,
    refetchInterval: 30_000,
  })
  const version =
    !liveness.error && server.token ? liveness.data?.version : undefined
  const status = (label: string, tone: ServerTone) => ({
    label,
    tone,
    version,
  })
  if (!server.token) return status('Locked', 'idle')
  if (health.isPending) return status('Checking', 'idle')
  if (health.error)
    return status(
      liveness.isSuccess ? 'Alive · readiness unavailable' : 'Unreachable',
      'warn',
    )
  return health.data.status === 'ready'
    ? status('Ready', 'ok')
    : status('Not ready', 'warn')
}
