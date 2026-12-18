import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Pause, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNotice, Spinner } from '@/components/ui/feedback'
import {
  peerQueryKey,
  recordPeerChange,
  refreshInventory,
} from '@/hooks/use-operations'
import { api, errorMessage } from '@/lib/api-client'
import { accessVerified } from '@/lib/api-protocol'
import type { AccessAction, Peer, ServerConnection } from '@/lib/api-types'

export function AccessStatus({
  peer,
  pending,
}: {
  peer: Peer
  pending?: AccessAction
}) {
  if (peer.state === 'suspended' && peer.observation)
    return (
      <ErrorNotice message="This suspended key is still present in WireGuard. Traffic may still pass." />
    )
  if (
    pending === 'suspend' ||
    peer.state === 'suspending' ||
    (peer.state === 'suspended' && !peer.applied)
  )
    return (
      <div className="notice" role="status">
        Suspension unverified. Traffic may still pass.
      </div>
    )
  if (pending === 'resume' || peer.state === 'resuming')
    return (
      <div className="notice" role="status">
        Resume pending. Wait for WireGuard to verify access.
      </div>
    )
  if (accessVerified(peer, 'suspend'))
    return (
      <div className="notice" role="status">
        Access suspended. WireGuard confirmed the key is absent. The address and
        profile are reserved.
      </div>
    )
  return null
}

export function AccessDialog({
  peer,
  server,
  action,
  enabled,
  onClose,
  onBack,
}: {
  peer: Peer
  server: ServerConnection
  action: AccessAction
  enabled: boolean
  onClose: () => void
  onBack: () => void
}) {
  const client = useQueryClient()
  const suspend = action === 'suspend'
  const label = suspend ? 'Suspend peer' : 'Resume peer'
  const Icon = suspend ? Pause : Play
  const change = useMutation({
    mutationFn: () => api.changeAccess(server, peer.id, action),
    retry: false,
    gcTime: 0,
    onSuccess: async (result) => {
      await recordPeerChange(client, server, result)
      onBack()
    },
    onError: () => {
      refreshInventory(client, server)
      void client.invalidateQueries({
        queryKey: peerQueryKey(server, peer.id),
        exact: true,
      })
    },
  })
  return (
    <Dialog
      title={`${label}?`}
      description={`${peer.address}/32 · ${server.name}`}
      onClose={onClose}
      busy={change.isPending}
    >
      <div className="dialog-body">
        <p>
          {suspend
            ? 'This blocks VPN access and keeps the client profile, address and traffic totals. Use a separate management connection. Traffic may still pass until suspension is verified.'
            : 'This restores VPN access with the original client profile and address. The client may need a fresh handshake.'}
        </p>
        {change.error && <ErrorNotice message={errorMessage(change.error)} />}
        {!enabled && !change.isPending && (
          <ErrorNotice message="Reopen peer details to check the current access state." />
        )}
        <div className="dialog-actions">
          <Button
            variant="outline"
            disabled={change.isPending}
            onClick={onBack}
          >
            Cancel
          </Button>
          <Button
            disabled={change.isPending || !enabled}
            onClick={() => change.mutate()}
          >
            {change.isPending ? <Spinner /> : <Icon />} {label}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
