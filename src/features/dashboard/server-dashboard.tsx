import { useState } from 'react'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { Activity, LockKeyhole, Plus, RefreshCw, Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CopyButton, ErrorNotice, Spinner } from '@/components/ui/feedback'
import { api, errorMessage, serverQueryKey } from '@/lib/api-client'
import type { Peer, ServerConnection, ServerInfo } from '@/lib/api-types'
import type { ServerTone } from '@/hooks/use-server-status'
import { CreatePeerDialog } from '@/features/peers/create-peer-dialog'
import { PeerDetailsDialog } from '@/features/peers/peer-details-dialog'
import { PeerList } from './peer-list'
import { Meter, SystemTelemetry, VpnTelemetry } from './telemetry-panels'
import { ServerHeading } from './server-heading'
import { TrackedOperations } from '@/features/peers/operation-status'
import { MetricsDialog } from './metrics-dialog'
import { VersionIndicator } from '@/components/version-indicator'
import { apiCapabilities } from '@/lib/api-protocol'
import type { PeerFilters } from '../../../shared/peer-fields'

type ReadinessQuery = UseQueryResult<Awaited<ReturnType<typeof api.ready>>>
type LivenessQuery = UseQueryResult<Awaited<ReturnType<typeof api.live>>>

function useServerQuery<T>(
  server: ServerConnection,
  key: string,
  read: (server: ServerConnection, signal: AbortSignal) => Promise<T>,
) {
  return useQuery({
    queryKey: [...serverQueryKey(server), key],
    queryFn: ({ signal }) => read(server, signal),
    refetchInterval: 15_000,
    retry: false,
  })
}

function useDashboardQueries(server: ServerConnection, filters: PeerFilters) {
  const health = useServerQuery(server, 'readiness', api.ready)
  const live = useServerQuery(server, 'liveness', api.live)
  const info = useServerQuery(server, 'server-info', api.server)
  const stats = useServerQuery(server, 'vpn-stats', api.stats)
  const system = useServerQuery(server, 'system', api.system)
  const capabilities = apiCapabilities(
    live.data?.version ?? health.data?.version ?? stats.data?.version,
  )
  const peerFilters = capabilities.peerManagement ? filters : {}
  const peers = useQuery({
    queryKey: [...serverQueryKey(server), 'peers', peerFilters],
    queryFn: ({ signal }) => api.peers(server, signal, peerFilters),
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
    capabilities,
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
  const [filters, setFilters] = useState<PeerFilters>({})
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
  } = useDashboardQueries(server, filters)
  const canCreate = peers.isSuccess

  return (
    <>
      <ServerHeading
        name={server.name}
        status={getConnectionStatus(health, live)}
        meta={
          <>
            <span className="mono">
              {health.data?.interface ?? 'WireGuard API'}
            </span>
            <span className="mono" title={server.url}>
              {new URL(server.url).host}
            </span>
            <VersionIndicator
              project="api"
              version={!live.error ? live.data?.version : undefined}
            />
          </>
        }
        actions={
          <>
            <Button variant="outline" onClick={() => setDialog('metrics')}>
              <Activity />
              Metrics
            </Button>
            <Button variant="outline" onClick={onSettings}>
              <Settings2 />
              Settings
            </Button>
            <Button
              variant="outline"
              className="icon-only"
              aria-label="Lock server"
              title="Forget this session’s API token"
              onClick={onLock}
            >
              <LockKeyhole />
            </Button>
            <Button disabled={!canCreate} onClick={() => setDialog('create')}>
              <Plus />
              Add peer
            </Button>
          </>
        }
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
      <TrackedOperations server={server} />
      <VpnTelemetry query={stats} />
      <div className="overview-row">
        <ServerInformation info={info.data} loading={info.isPending} />
        <SystemTelemetry query={system} />
      </div>
      <PeerList
        filters={capabilities.peerManagement ? filters : undefined}
        onFilters={setFilters}
        peers={peers.data}
        loading={peers.isPending}
        refreshing={refreshing}
        canCreate={canCreate}
        updatedAt={peers.dataUpdatedAt}
        onRefresh={refresh}
        onCreate={() => setDialog('create')}
        onSelect={setDialog}
      />
      {dialog === 'create' && (
        <CreatePeerDialog
          server={server}
          serverPublicKey={info.data?.public_key}
          supportsManagement={capabilities.peerManagement}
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
          supportsManagement={capabilities.peerManagement}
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

function getConnectionStatus(
  health: ReadinessQuery,
  live: LivenessQuery,
): { label: string; tone: ServerTone } {
  if (health.isPending) return { label: 'Checking', tone: 'idle' }
  if (health.error)
    return {
      label:
        live.data && !live.error
          ? 'Alive · readiness unavailable'
          : 'Unreachable',
      tone: 'warn',
    }
  return health.data?.status === 'ready'
    ? { label: 'Ready', tone: 'ok' }
    : { label: 'Not ready', tone: 'warn' }
}

function ServerInformation({
  info,
  loading,
}: {
  info?: ServerInfo
  loading: boolean
}) {
  if (!info)
    return loading ? (
      <section className="panel" aria-label="VPN server information">
        <div className="loading-inline" role="status">
          <Spinner />
          Loading server details…
        </div>
      </section>
    ) : null
  const used = info.capacity ? (info.reserved / info.capacity) * 100 : 0
  return (
    <section className="panel server-panel" aria-labelledby="server-heading">
      <h2 id="server-heading">Server</h2>
      <dl className="server-facts">
        <div>
          <dt>VPN endpoint</dt>
          <dd className="mono">{info.endpoint}</dd>
        </div>
        <div>
          <dt>Address</dt>
          <dd className="mono">{info.address}</dd>
        </div>
        <div>
          <dt>
            Pool <span className="mono">{info.pool}</span>
          </dt>
          <dd>
            <Meter percent={used} />
            <span className="fact-note">
              {info.reserved} reserved / {info.capacity} total ·{' '}
              {info.available} available
            </span>
          </dd>
        </div>
      </dl>
      <div className="key-field">
        <span id="server-key-label">Public key</span>
        <div>
          <code aria-labelledby="server-key-label">{info.public_key}</code>
          <CopyButton text={info.public_key} label="Copy public key" iconOnly />
        </div>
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
