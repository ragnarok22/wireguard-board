import { useState } from 'react'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import {
  Activity,
  LockKeyhole,
  Plus,
  Radio,
  RefreshCw,
  Settings2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ErrorNotice } from '@/components/ui/feedback'
import { api, errorMessage, serverQueryKey } from '@/lib/api-client'
import type { Peer, ServerConnection } from '@/lib/api-types'
import { uptimeLabel } from '@/lib/formatters'
import { CreatePeerDialog } from '@/features/peers/create-peer-dialog'
import { PeerDetailsDialog } from '@/features/peers/peer-details-dialog'
import { PeerList } from './peer-list'
import { SystemTelemetry, VpnTelemetry } from './telemetry-panels'
import { TrackedOperations } from '@/features/peers/operation-status'
import { MetricsDialog } from './metrics-dialog'
import { VersionIndicator } from '@/components/version-indicator'
import { apiCapabilities } from '@/lib/api-protocol'

type ReadinessQuery = UseQueryResult<Awaited<ReturnType<typeof api.ready>>>
type LivenessQuery = UseQueryResult<Awaited<ReturnType<typeof api.live>>>

function useDashboardQueries(server: ServerConnection) {
  const health = useQuery({
    queryKey: [...serverQueryKey(server), 'readiness'],
    queryFn: ({ signal }) => api.ready(server, signal),
    refetchInterval: 15_000,
  })
  const peers = useQuery({
    queryKey: [...serverQueryKey(server), 'peers'],
    queryFn: ({ signal }) => api.peers(server, signal),
    refetchInterval: 15_000,
  })
  const live = useQuery({
    queryKey: [...serverQueryKey(server), 'liveness'],
    queryFn: ({ signal }) => api.live(server, signal),
    refetchInterval: 15_000,
  })
  const info = useQuery({
    queryKey: [...serverQueryKey(server), 'server-info'],
    queryFn: ({ signal }) => api.server(server, signal),
    refetchInterval: 15_000,
  })
  const stats = useQuery({
    queryKey: [...serverQueryKey(server), 'vpn-stats'],
    queryFn: ({ signal }) => api.stats(server, signal),
    refetchInterval: 15_000,
    retry: false,
  })
  const system = useQuery({
    queryKey: [...serverQueryKey(server), 'system'],
    queryFn: ({ signal }) => api.system(server, signal),
    refetchInterval: 15_000,
    retry: false,
  })
  const queries = [health, peers, info, live, stats, system]
  return {
    health,
    peers,
    info,
    live,
    stats,
    system,
    refreshing: queries.some((query) => query.isFetching),
    refresh: () => queries.forEach((query) => void query.refetch()),
    capabilities: apiCapabilities(
      live.data?.version ?? health.data?.version ?? stats.data?.version,
    ),
  }
}

export function ServerDashboard({
  server,
  onSettings,
  onLock,
  onNotice,
}: {
  server: ServerConnection
  onSettings: () => void
  onLock: () => void
  onNotice: (message: string) => void
}) {
  const [dialog, setDialog] = useState<'create' | 'metrics' | Peer | null>(null)
  const {
    health,
    peers,
    info,
    live,
    stats,
    system,
    refreshing,
    refresh,
    capabilities,
  } = useDashboardQueries(server)
  const canCreate = peers.isSuccess

  return (
    <>
      <header className="page-heading">
        <div>
          <div className="eyebrow">SERVER OVERVIEW</div>
          <h1>{server.name}</h1>
          <p>Keep your network close. Your configuration, under control.</p>
        </div>
        <div className="heading-actions">
          <Button variant="outline" onClick={() => setDialog('metrics')}>
            <Activity />
            Metrics
          </Button>
          <Button variant="outline" onClick={onSettings}>
            <Settings2 />
            Connection
          </Button>
          <Button disabled={!canCreate} onClick={() => setDialog('create')}>
            <Plus />
            Add peer
          </Button>
        </div>
      </header>
      <ServerConnectionStrip
        server={server}
        health={health}
        live={live}
        onLock={onLock}
      />
      <DashboardErrors
        health={health}
        peerError={peers.error}
        infoError={info.error}
        liveError={live.error}
        hasPeerData={!!peers.data}
        refreshing={refreshing}
        onRefresh={refresh}
        onSettings={onSettings}
      />
      {info.data && (
        <section
          className="server-information"
          aria-label="VPN server information"
        >
          <dl className="detail-grid">
            <div>
              <dt>VPN endpoint</dt>
              <dd>{info.data.endpoint}</dd>
            </div>
            <div>
              <dt>Server address / pool</dt>
              <dd>
                {info.data.address} · {info.data.pool}
              </dd>
            </div>
            <div>
              <dt>Address capacity</dt>
              <dd>
                {info.data.reserved} reserved / {info.data.capacity} total ·{' '}
                {info.data.available} available
              </dd>
            </div>
            <div>
              <dt>Server public key</dt>
              <dd className="full-key">{info.data.public_key}</dd>
            </div>
          </dl>
        </section>
      )}
      <TrackedOperations server={server} />
      <VpnTelemetry query={stats} />
      <SystemTelemetry query={system} />
      <PeerList
        peers={peers.data}
        loading={peers.isPending}
        refreshing={refreshing}
        canCreate={canCreate}
        updatedAt={peers.dataUpdatedAt}
        onRefresh={refresh}
        onCreate={() => setDialog('create')}
        onSelect={setDialog}
      />
      <div className="overview-footnote">
        <span>
          <LockKeyhole size={14} />
          Tokens stay in this session. You’re in control.
        </span>
        <span>
          {health.data && `Uptime ${uptimeLabel(health.data.uptime_seconds)}`}
        </span>
      </div>
      {dialog === 'create' && (
        <CreatePeerDialog
          server={server}
          serverPublicKey={info.data?.public_key}
          supportsPsk={
            capabilities.psk || peers.data?.[0]?.psk_enabled !== undefined
          }
          onClose={() => setDialog(null)}
        />
      )}
      {dialog && typeof dialog === 'object' && (
        <PeerDetailsDialog
          server={server}
          peer={dialog}
          supportsStats={capabilities.peerStats}
          onClose={() => setDialog(null)}
          onDeleted={onNotice}
        />
      )}
      {dialog === 'metrics' && (
        <MetricsDialog server={server} onClose={() => setDialog(null)} />
      )}
    </>
  )
}

function getConnectionStatus(health: ReadinessQuery, live: LivenessQuery) {
  if (health.isPending) return 'Checking'
  if (health.error)
    return live.data && !live.error
      ? 'Alive · readiness unavailable'
      : 'Unreachable'
  return health.data?.status === 'ready' ? 'Ready' : 'Not ready'
}

function ServerConnectionStrip({
  server,
  health,
  live,
  onLock,
}: {
  server: ServerConnection
  health: ReadinessQuery
  live: LivenessQuery
  onLock: () => void
}) {
  const healthy = !health.error && health.data?.status === 'ready'
  const status = getConnectionStatus(health, live)
  return (
    <section className="server-strip" aria-label="Server connection">
      <div className="server-strip-address">
        <span className="server-icon">
          <Radio size={20} />
        </span>
        <div>
          <strong>{new URL(server.url).host}</strong>
          <span className="connection-url">
            {health.data?.interface ?? 'WireGuard API'}{' '}
            <span className="separator">/</span> {server.url}
          </span>
          <VersionIndicator
            project="api"
            version={!live.error ? live.data?.version : undefined}
          />
        </div>
      </div>
      <div className="server-strip-actions">
        <span
          className={`status-badge ${healthy ? 'healthy' : health.isPending ? '' : 'unhealthy'}`}
        >
          <span className="status-dot" />
          {status}
        </span>
        <button
          className="icon-button"
          aria-label="Lock server"
          title="Forget this session’s API token"
          onClick={onLock}
        >
          <LockKeyhole size={17} />
        </button>
      </div>
    </section>
  )
}

function DashboardErrors({
  health,
  peerError,
  infoError,
  liveError,
  hasPeerData,
  refreshing,
  onRefresh,
  onSettings,
}: {
  health: ReadinessQuery
  peerError: Error | null
  infoError: Error | null
  liveError: Error | null
  hasPeerData: boolean
  refreshing: boolean
  onRefresh: () => void
  onSettings: () => void
}) {
  const error = peerError ?? infoError ?? health.error ?? liveError
  return (
    <>
      {error && (
        <div className="dashboard-error">
          <ErrorNotice
            message={`${errorMessage(error)}${hasPeerData ? ' Previously fetched data is shown below.' : ''}`}
          />
          <div className="button-row">
            <Button variant="outline" onClick={onRefresh} disabled={refreshing}>
              <RefreshCw />
              Retry
            </Button>
            <Button variant="outline" onClick={onSettings}>
              Check connection
            </Button>
          </div>
        </div>
      )}
      {health.data?.status === 'not_ready' && !health.error && (
        <ErrorNotice
          message={`The API is reachable but not ready. Reason: ${health.data.reason ?? 'unavailable'}. Pending operations may still be reconciling.`}
        />
      )}
    </>
  )
}
