import { useState } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  CircleHelp,
  FileCode2,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/feedback'
import type { Peer } from '@/lib/api-types'
import { accessVerified } from '@/lib/api-protocol'
import { peerStateSchema, type PeerFilters } from '../../../shared/peer-fields'
import { PeerFiltersForm } from './peer-filters'
import {
  formatBytes,
  handshakeLabel,
  isRecentlyActive,
  shortKey,
} from '@/lib/formatters'

function peerActivity(peer: Peer) {
  if (peer.state !== 'active') return peer.state
  if (!peer.applied) return 'Not applied'
  if (!peer.observation) return 'Unavailable'
  if (isRecentlyActive(peer.observation.latest_handshake)) return 'Recent'
  return peer.observation.latest_handshake ? 'Idle' : 'Never seen'
}

function matchesFilter(peer: Peer, filter: string) {
  switch (filter) {
    case 'all':
      return true
    case 'recent':
      return peerActivity(peer) === 'Recent'
    case 'idle':
      return ['Idle', 'Never seen'].includes(peerActivity(peer))
    case 'unavailable':
      return (
        !accessVerified(peer, 'suspend') && (!peer.observation || !peer.applied)
      )
    default:
      return peer.state === filter
  }
}

function PeerActivityTag({ peer }: { peer: Peer }) {
  const warning = peer.state === 'suspended' && !accessVerified(peer, 'suspend')
  const label = warning
    ? peer.observation
      ? 'Key still present'
      : 'Suspension unverified'
    : peerActivity(peer)
  return (
    <span
      className={`activity-tag ${warning ? 'warning' : label === 'Recent' ? 'recent' : ''}`}
    >
      <span className="status-dot" />
      {label}
    </span>
  )
}

function PeerPskLabel({ peer }: { peer: Peer }) {
  if (peer.psk_enabled === undefined) return null
  const enabled = peer.psk_enabled && peer.state === 'active' && peer.applied
  return (
    <span className={`psk-label ${enabled ? 'enabled' : ''}`}>
      PSK {peer.psk_enabled ? 'on' : 'off'}
      {peer.state === 'suspended'
        ? ' · saved'
        : !peer.applied && ' · unverified'}
    </span>
  )
}

function PeerRow({
  peer,
  onSelect,
}: {
  peer: Peer
  onSelect: (peer: Peer) => void
}) {
  const observation = peer.observation
  return (
    <tr>
      <td>
        <div className="peer-identity">
          <button className="peer-link" onClick={() => onSelect(peer)}>
            {peer.name ?? peer.address}
          </button>
          {peer.name && <span className="mono">{peer.address}</span>}
          <span className="mono">{shortKey(peer.public_key)}</span>
          <PeerPskLabel peer={peer} />
        </div>
      </td>
      <td>
        <PeerActivityTag peer={peer} />
      </td>
      <td className="muted-cell">
        {observation ? handshakeLabel(observation.latest_handshake) : '—'}
      </td>
      <td>
        <div className="traffic-values">
          <span>
            <ArrowDownLeft size={13} aria-label="Received" />
            {observation ? formatBytes(observation.transfer_rx) : '—'}
          </span>
          <span>
            <ArrowUpRight size={13} aria-label="Sent" />
            {observation ? formatBytes(observation.transfer_tx) : '—'}
          </span>
        </div>
      </td>
      <td>
        <button
          className="icon-button bordered"
          aria-label={`View peer ${peer.address}/32`}
          onClick={() => onSelect(peer)}
        >
          <ChevronRight size={16} />
        </button>
      </td>
    </tr>
  )
}

function PeerEmptyState({
  loading,
  unavailable,
  empty,
  canCreate,
  onCreate,
  onClear,
}: {
  loading: boolean
  unavailable: boolean
  empty: boolean
  canCreate: boolean
  onCreate: () => void
  onClear: () => void
}) {
  if (loading)
    return (
      <div className="panel-empty" role="status">
        <Spinner />
        <h3>Loading your peers</h3>
        <p>Fetching the current WireGuard snapshot.</p>
      </div>
    )
  if (unavailable)
    return (
      <div className="panel-empty">
        <CircleHelp size={32} />
        <h3>Peers could not be loaded</h3>
        <p>Check the connection and try again.</p>
      </div>
    )
  if (empty)
    return (
      <div className="panel-empty">
        <span className="empty-icon">
          <FileCode2 />
        </span>
        <h3>Your first connection starts here</h3>
        <p>Add a peer to generate a ready-to-import WireGuard configuration.</p>
        <Button disabled={!canCreate} onClick={onCreate}>
          <Plus />
          Add your first peer
        </Button>
      </div>
    )
  return (
    <div className="panel-empty">
      <Search size={28} />
      <h3>No matching peers</h3>
      <p>Try a different search or clear the filters.</p>
      <Button variant="outline" onClick={onClear}>
        Clear filters
      </Button>
    </div>
  )
}

function getPeerResults(
  peers: Peer[] | undefined,
  filters: PeerFilters | undefined,
  search: string,
  activity: string,
) {
  const filterCount = filters
    ? Object.entries(filters).filter(
        ([key, value]) => key !== 'state' && value !== undefined,
      ).length
    : 0
  const allPeers = peers ?? []
  const normalizedSearch = search.toLowerCase().trim()
  const visiblePeers = allPeers.filter((peer) => {
    if (!matchesFilter(peer, activity)) return false
    if (!normalizedSearch) return true
    return [
      peer.name,
      peer.external_id,
      peer.description,
      peer.public_key,
      peer.id,
      peer.address,
      peer.observation?.endpoint,
    ].some((value) => value?.toLowerCase().includes(normalizedSearch))
  })
  const empty =
    allPeers.length === 0 &&
    !filterCount &&
    activity === 'all' &&
    !normalizedSearch
  const summary = peers
    ? `Showing ${visiblePeers.length} of ${peers.length} ${filters?.state || filterCount ? 'matching ' : ''}peers`
    : 'Waiting for server data'
  return { filterCount, visiblePeers, empty, summary }
}

export function PeerList({
  filters,
  onFilters,
  peers,
  loading,
  refreshing,
  canCreate,
  updatedAt,
  onRefresh,
  onCreate,
  onSelect,
}: {
  filters?: PeerFilters
  onFilters: (filters: PeerFilters) => void
  peers?: Peer[]
  loading: boolean
  refreshing: boolean
  canCreate: boolean
  updatedAt: number
  onRefresh: () => void
  onCreate: () => void
  onSelect: (peer: Peer) => void
}) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [showFilters, setShowFilters] = useState(false)
  const { filterCount, visiblePeers, empty, summary } = getPeerResults(
    peers,
    filters,
    search,
    filter,
  )
  function clearFilters() {
    setSearch('')
    setFilter('all')
    setShowFilters(false)
    onFilters({})
  }
  return (
    <section className="panel peer-panel" aria-labelledby="peers-heading">
      <div className="panel-heading">
        <h2 id="peers-heading">
          Peers <span className="count-tag">{peers ? peers.length : '—'}</span>
        </h2>
        <div className="table-toolbar">
          <label className="search-field">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search peers"
              placeholder={
                filters
                  ? 'Search name, IP, ID or key'
                  : 'Search IP, ID, key or endpoint'
              }
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <label className="filter-field">
            <span className="sr-only">Filter peers by activity</span>
            <select
              value={filter}
              onChange={(event) => {
                const value = event.target.value
                setFilter(value)
                if (filters)
                  onFilters({
                    ...filters,
                    state: peerStateSchema.safeParse(value).data,
                  })
              }}
            >
              <option value="all">All activity</option>
              <option value="recent">Recently active</option>
              <option value="idle">Idle / never seen</option>
              <option value="active">Active peers</option>
              <option value="pending">Pending application</option>
              {filters && (
                <>
                  <option value="suspending">Suspending</option>
                  <option value="suspended">Suspended</option>
                  <option value="resuming">Resuming</option>
                </>
              )}
              <option value="deleting">Deleting</option>
              <option value="unavailable">Unavailable / not applied</option>
            </select>
          </label>
          {filters && (
            <Button
              className="peer-filter-toggle"
              variant="outline"
              aria-label="Filter peers"
              aria-expanded={showFilters}
              onClick={() => setShowFilters(!showFilters)}
            >
              <SlidersHorizontal /> Filters
              {filterCount > 0 && ` (${filterCount})`}
            </Button>
          )}
          <button
            className="icon-button bordered field-height"
            aria-label="Refresh"
            title="Refresh peers"
            onClick={onRefresh}
            disabled={refreshing}
          >
            {refreshing ? <Spinner /> : <RefreshCw size={16} />}
          </button>
        </div>
      </div>
      {filters && showFilters && (
        <PeerFiltersForm
          filters={filters}
          onClear={clearFilters}
          onApply={(values) => {
            onFilters(values)
            setShowFilters(false)
          }}
        />
      )}
      {!loading && peers && visiblePeers.length > 0 ? (
        <div className="table-scroll">
          <table className="peer-table">
            <thead>
              <tr>
                <th scope="col">Peer</th>
                <th scope="col">Status</th>
                <th scope="col">Last handshake</th>
                <th scope="col">Traffic</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visiblePeers.map((peer) => (
                <PeerRow key={peer.id} peer={peer} onSelect={onSelect} />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <PeerEmptyState
          loading={loading}
          unavailable={!peers}
          empty={empty}
          canCreate={canCreate}
          onCreate={onCreate}
          onClear={clearFilters}
        />
      )}
      <div className="table-footer">
        <span>{summary}</span>
        <span>
          <span className="status-dot tone-ok" />
          Live · every 15s
          {updatedAt > 0 &&
            ` · Updated ${new Date(updatedAt).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`}
        </span>
      </div>
    </section>
  )
}
