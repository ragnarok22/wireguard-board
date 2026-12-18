import { useState } from 'react'
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query'
import {
  Download,
  FileCode2,
  KeyRound,
  Pause,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { CopyButton, ErrorNotice, Spinner } from '@/components/ui/feedback'
import { api, errorMessage, serverQueryKey } from '@/lib/api-client'
import type { AccessAction, Peer, ServerConnection } from '@/lib/api-types'
import { accessVerified } from '@/lib/api-protocol'
import { downloadText } from '@/lib/client-config'
import { formatBytes, handshakeLabel, shortKey } from '@/lib/formatters'
import {
  clearPendingPeerChange,
  type PendingPeerChange,
  peerQueryKey,
  refreshInventory,
  trackOperation,
  usePendingPeerChanges,
} from '@/hooks/use-operations'
import { AccessDialog, AccessStatus } from './peer-access'
import { EditPeerDialog, PeerProfile } from './peer-metadata'
import { PeerUsage } from './peer-usage'
import { PskDialog } from './psk-dialog'

type PeerDialogProps = {
  server: ServerConnection
  peer: Peer
  supportsStats?: boolean
  supportsManagement?: boolean
  onClose: () => void
  onDeleted: (message: string) => void
}

function accessAction(peer: Peer): AccessAction | undefined {
  if (peer.state === 'active') return 'suspend'
  if (peer.state === 'suspended')
    return accessVerified(peer, 'suspend') ? 'resume' : 'suspend'
}

function DeletePeerDialog({
  server,
  peer,
  supportsStats,
  onClose,
  onDeleted,
  onCancel,
}: PeerDialogProps & { onCancel: () => void }) {
  const client = useQueryClient()
  const deletion = useMutation({
    mutationFn: () => api.deletePeer(server, peer.id),
    retry: false,
    onSuccess: (operation) => {
      if (operation) trackOperation(client, server, operation)
      else refreshInventory(client, server)
      clearPendingPeerChange(client, server, peer.id)
      client.removeQueries({
        queryKey: peerQueryKey(server, peer.id),
      })
      client.removeQueries({
        queryKey: [...serverQueryKey(server), 'config-template', peer.id],
      })
      onDeleted(
        operation
          ? 'Revocation pending. The address stays reserved until VPN access removal is verified.'
          : 'Peer deleted. Its VPN access has been removed.',
      )
      onClose()
    },
  })
  return (
    <Dialog
      title="Delete this peer?"
      description={`${shortKey(peer.public_key)} · ${server.name}`}
      onClose={onClose}
      busy={deletion.isPending}
    >
      <div className="dialog-body">
        <div className="notice notice-error">
          <Trash2 size={18} />
          <span>
            This removes <strong>{peer.address}</strong> from{' '}
            <strong>{server.name}</strong>. The device will lose VPN access.
            {supportsStats &&
              ' Confirmed revocation also deletes its persistent traffic totals.'}
          </span>
        </div>
        {deletion.error && (
          <ErrorNotice message={errorMessage(deletion.error)} />
        )}
        <div className="dialog-actions">
          <Button
            variant="outline"
            disabled={deletion.isPending}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={deletion.isPending}
            onClick={() => deletion.mutate()}
          >
            {deletion.isPending ? <Spinner /> : <Trash2 />}
            {deletion.isPending ? 'Deleting…' : 'Delete peer'}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

export function PeerDetailsDialog(props: PeerDialogProps) {
  const {
    server,
    peer,
    supportsStats = true,
    supportsManagement,
    onClose,
  } = props
  const [view, setView] = useState<
    'details' | 'template' | 'delete' | 'psk' | 'edit' | AccessAction
  >('details')
  const [pskNotice, setPskNotice] = useState('')
  const pending = usePendingPeerChanges(server).find(({ id }) => id === peer.id)
  const detail = useQuery({
    queryKey: peerQueryKey(server, peer.id),
    queryFn: ({ signal }) => api.peer(server, peer.id, signal),
    enabled: !pending && view !== 'delete',
    refetchInterval: 15_000,
    staleTime: 0,
  })
  const data = detail.data ?? peer
  const action = accessAction(data)
  const canChange = detail.isSuccess && !pending
  const back = () => setView('details')
  if (view === 'edit')
    return (
      <EditPeerDialog
        server={server}
        peer={data}
        onBack={back}
        onClose={onClose}
      />
    )
  if (view === 'suspend' || view === 'resume')
    return (
      <AccessDialog
        server={server}
        peer={data}
        action={view}
        enabled={canChange && view === action}
        onBack={back}
        onClose={onClose}
      />
    )
  if (view === 'delete')
    return (
      <DeletePeerDialog
        {...props}
        peer={data}
        supportsStats={supportsStats}
        onCancel={() => setView('details')}
      />
    )
  if (view === 'psk')
    return (
      <PskDialog
        server={server}
        peer={data}
        onBack={() => setView('details')}
        onClose={onClose}
        onChanged={(message) => {
          setPskNotice(message)
          setView('details')
        }}
      />
    )
  return (
    <Dialog
      title="Peer details"
      description={`${data.address}/32 · ${server.name}`}
      onClose={onClose}
      wide
    >
      <div className="dialog-body">
        <PeerDetailsStatus detail={detail} pending={pending} />
        {supportsManagement && (
          <PeerProfile
            peer={data}
            loaded={detail.isSuccess}
            onEdit={() => setView('edit')}
          />
        )}
        <PeerPskSummary
          peer={data}
          pending={pending}
          loaded={detail.isSuccess}
          onManage={() => {
            setPskNotice('')
            setView('psk')
          }}
        />
        {pskNotice && (
          <div className="notice notice-success" role="status">
            {pskNotice}
          </div>
        )}
        {supportsStats && <PeerUsage server={server} id={peer.id} />}
        <PeerObservationDetails peer={data} />
        <PeerStateDetails peer={data} loaded={detail.isSuccess} />
        <div className="field peer-public-key">
          <span>Public key</span>
          <code className="full-key">{data.public_key}</code>
          <CopyButton text={data.public_key} label="Copy public key" />
        </div>
        {view === 'template' ? (
          <PeerConfigTemplate server={server} peer={data} />
        ) : (
          <Button variant="outline" onClick={() => setView('template')}>
            <FileCode2 />
            View config template
          </Button>
        )}
        <div className="dialog-actions">
          <Button variant="destructive" onClick={() => setView('delete')}>
            <Trash2 />
            Delete peer
          </Button>
          <PeerAccessButton
            action={supportsManagement ? action : undefined}
            enabled={canChange}
            onAction={(next) => {
              setPskNotice('')
              setView(next)
            }}
          />
          <Button variant="outline" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

function PeerDetailsStatus({
  detail,
  pending,
}: {
  detail: UseQueryResult<Peer>
  pending?: PendingPeerChange
}) {
  if (detail.isPending)
    return (
      <div className="loading-inline">
        <Spinner />
        Loading current peer details…
      </div>
    )
  if (detail.isError)
    return (
      <>
        <ErrorNotice message={errorMessage(detail.error)} />
        <Button
          variant="outline"
          onClick={() => {
            void detail.refetch()
          }}
        >
          <RefreshCw />
          Retry details
        </Button>
      </>
    )
  return (
    <AccessStatus
      peer={detail.data}
      pending={pending?.action === 'psk' ? undefined : pending?.action}
    />
  )
}

function PeerAccessButton({
  action,
  enabled,
  onAction,
}: {
  action?: AccessAction
  enabled: boolean
  onAction: (action: AccessAction) => void
}) {
  if (!action) return null
  const suspend = action === 'suspend'
  const Icon = suspend ? Pause : Play
  return (
    <Button
      variant="outline"
      disabled={!enabled}
      onClick={() => onAction(action)}
    >
      <Icon /> {suspend ? 'Suspend peer' : 'Resume peer'}
    </Button>
  )
}

function PeerStateDetails({ peer, loaded }: { peer: Peer; loaded: boolean }) {
  const status =
    loaded && accessVerified(peer, 'suspend')
      ? 'Absent'
      : loaded && accessVerified(peer, 'resume')
        ? 'Installed'
        : 'Unverified'
  return (
    <dl className="detail-grid peer-metadata">
      <div>
        <dt>State</dt>
        <dd>{peer.state}</dd>
      </div>
      <div>
        <dt>WireGuard</dt>
        <dd>{status}</dd>
      </div>
      <div>
        <dt>Peer ID</dt>
        <dd className="full-key">{peer.id}</dd>
      </div>
      <div>
        <dt>Created</dt>
        <dd>{new Date(peer.created_at * 1000).toLocaleString()}</dd>
      </div>
    </dl>
  )
}

function pskStatus(peer: Peer, verified: boolean, pending?: PendingPeerChange) {
  if (pending?.action === 'psk')
    return `${pending.enabled ? 'Activation' : 'Removal'} pending`
  const setting = peer.psk_enabled ? 'Enabled' : 'Disabled'
  if (peer.state === 'suspended') return `${setting} · saved`
  return verified ? setting : `${setting} · unverified`
}

function PeerPskSummary({
  peer,
  pending,
  loaded,
  onManage,
}: {
  peer: Peer
  pending?: PendingPeerChange
  loaded: boolean
  onManage: () => void
}) {
  if (peer.psk_enabled === undefined) return null
  const verified = loaded && peer.state === 'active' && peer.applied && !pending
  return (
    <div className="psk-summary">
      <div>
        <KeyRound size={16} />
        <strong>Preshared key</strong>
        <span
          className={`activity-tag ${peer.psk_enabled && verified ? 'recent' : ''}`}
        >
          {pskStatus(peer, verified, pending)}
        </span>
      </div>
      {peer.state === 'active' && (
        <Button
          variant="outline"
          disabled={!!pending || !loaded}
          onClick={onManage}
        >
          Manage PSK
        </Button>
      )}
    </div>
  )
}

function PeerObservationDetails({ peer: data }: { peer: Peer }) {
  return (
    <dl className="detail-grid interface-details">
      <div>
        <dt>VPN address</dt>
        <dd>{data.address}/32</dd>
      </div>
      <div>
        <dt>Endpoint</dt>
        <dd>
          {data.observation
            ? data.observation.endpoint || 'Not seen yet'
            : 'Unavailable'}
        </dd>
      </div>
      <div>
        <dt>Last handshake</dt>
        <dd>
          {data.observation
            ? handshakeLabel(data.observation.latest_handshake)
            : 'Unavailable'}
        </dd>
      </div>
      <div>
        <dt>Keepalive</dt>
        <dd>
          {data.observation
            ? data.observation.persistent_keepalive
              ? `${data.observation.persistent_keepalive}s`
              : 'Off'
            : 'Unavailable'}
        </dd>
      </div>
      <div>
        <dt>Interface RX · received by server</dt>
        <dd>
          {data.observation ? formatBytes(data.observation.transfer_rx) : '—'}
        </dd>
      </div>
      <div>
        <dt>Interface TX · sent by server</dt>
        <dd>
          {data.observation ? formatBytes(data.observation.transfer_tx) : '—'}
        </dd>
      </div>
    </dl>
  )
}

function PeerConfigTemplate({
  server,
  peer,
}: {
  server: ServerConnection
  peer: Peer
}) {
  const config = useQuery({
    queryKey: [
      ...serverQueryKey(server),
      'config-template',
      peer.id,
      peer.psk_enabled,
    ],
    queryFn: ({ signal }) => api.peerConfig(server, peer.id, signal),
    gcTime: 0,
  })
  return (
    <div className="config-template">
      <div className="notice">
        This is a configuration template, not a ready-to-import client file.
        Replace &lt;YOUR_PRIVATE_KEY&gt; locally with your retained private key
        before importing. The API cannot recover a generated private key.
        {config.data?.config.includes('<YOUR_PRESHARED_KEY>') &&
          ' Replace <YOUR_PRESHARED_KEY> with the PSK you saved. The API cannot recover it.'}
      </div>
      {config.isPending && (
        <div className="loading-inline">
          <Spinner />
          Loading configuration…
        </div>
      )}
      {config.error && (
        <>
          <ErrorNotice message={errorMessage(config.error)} />
          <Button
            variant="outline"
            onClick={() => {
              void config.refetch()
            }}
          >
            Retry configuration
          </Button>
        </>
      )}
      {config.isSuccess && (
        <>
          <pre tabIndex={0}>{config.data.config}</pre>
          <div className="button-row">
            <CopyButton text={config.data.config} label="Copy template" />
            <Button
              variant="outline"
              onClick={() =>
                downloadText(config.data!.config, 'wireguard-template.conf')
              }
            >
              <Download />
              Download template .conf
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
