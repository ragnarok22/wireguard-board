import { Button } from '@/components/ui/button'
import { ErrorNotice, Spinner } from '@/components/ui/feedback'
import {
  type PendingPeerChange,
  useOperation,
  usePendingPeerChanges,
  usePeerProgress,
  useTrackedOperations,
} from '@/hooks/use-operations'
import { errorMessage } from '@/lib/api-client'
import type { OperationResponse, ServerConnection } from '@/lib/api-types'

function OperationStatus({
  server,
  initial,
}: {
  server: ServerConnection
  initial: OperationResponse
}) {
  const query = useOperation(server, initial)
  const operation = query.data?.operation ?? initial.operation
  const action = operation.kind === 'create' ? 'Creation' : 'Revocation'
  return (
    <div className="notice" role="status">
      {operation.status === 'pending' && <Spinner />}
      <div>
        <strong>
          {action} {operation.status} · {operation.address}
        </strong>
        <div>
          {operation.status === 'pending'
            ? 'The backend is reconciling this operation. VPN access changes are not yet confirmed.'
            : operation.status === 'cancelled'
              ? 'Creation was superseded by deletion.'
              : operation.kind === 'delete'
                ? 'VPN access has been removed.'
                : 'WireGuard verified the original creation.'}
        </div>
        {operation.status === 'pending' && operation.error && (
          <div>Last backend error: {operation.error}</div>
        )}
        {query.error && (
          <>
            <ErrorNotice message={errorMessage(query.error)} />
            <Button
              variant="outline"
              onClick={() => {
                void query.refetch()
              }}
            >
              Check operation
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

function PeerChangeStatus({
  server,
  change,
}: {
  server: ServerConnection
  change: PendingPeerChange
}) {
  const query = usePeerProgress(server, change)
  const label =
    change.action === 'psk'
      ? `PSK ${change.enabled ? 'activation' : 'removal'}`
      : change.action === 'suspend'
        ? 'Suspension'
        : 'Resume'
  return (
    <div className="notice" role="status">
      <Spinner />
      <div>
        <strong>
          {label} pending · {change.address}
        </strong>
        <div>
          {change.action === 'suspend'
            ? 'Traffic may still pass until WireGuard confirms removal.'
            : 'Waiting for WireGuard to apply the change.'}
        </div>
        {query.error && <ErrorNotice message={errorMessage(query.error)} />}
      </div>
      <Button
        variant="outline"
        disabled={query.isFetching}
        onClick={() => void query.refetch()}
      >
        Check peer
      </Button>
    </div>
  )
}

export function TrackedOperations({ server }: { server: ServerConnection }) {
  const operations = useTrackedOperations(server)
  const changes = usePendingPeerChanges(server)
  return operations.length > 0 || changes.length > 0 ? (
    <section aria-label="Operation progress">
      {operations.map((item) => (
        <OperationStatus
          key={item.operation.id}
          server={server}
          initial={item}
        />
      ))}
      {changes.map((change) => (
        <PeerChangeStatus key={change.id} server={server} change={change} />
      ))}
    </section>
  ) : null
}
