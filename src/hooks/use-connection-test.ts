import { useMutation } from '@tanstack/react-query'
import { api } from '@/lib/api-client'
import type { ServerConnection } from '@/lib/api-types'

/** Saves a connection only after its token passes an authenticated request. */
export function useConnectionTest(
  onConnected: (server: ServerConnection) => void,
) {
  return useMutation({
    mutationFn: async (candidate: ServerConnection) => {
      await api.testConnection(candidate)
      return candidate
    },
    onSuccess: onConnected,
    retry: false,
    gcTime: 0,
  })
}
