import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDownLeft, ArrowUpRight, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/feedback'
import { QueryFeedback } from '@/features/dashboard/telemetry-panels'
import { peerQueryKey } from '@/hooks/use-operations'
import { api, ApiError } from '@/lib/api-client'
import type { ServerConnection } from '@/lib/api-types'
import { formatBytes, formatRate } from '@/lib/formatters'

function timestamp(seconds: number | null) {
  return seconds === null
    ? 'Unknown'
    : new Date(seconds * 1000).toLocaleString()
}

export function PeerUsage({
  server,
  id,
}: {
  server: ServerConnection
  id: string
}) {
  const [windowSeconds, setWindowSeconds] = useState(180)
  const usage = useQuery({
    queryKey: [...peerQueryKey(server, id), 'stats', windowSeconds],
    queryFn: ({ signal }) => api.peerStats(server, id, signal, windowSeconds),
    refetchInterval: ({ state }) => {
      if (state.error instanceof ApiError) {
        if (state.error.status === 404) return false
        // A newly applied peer may be waiting for the first telemetry sample.
        if (
          state.error.status === 503 &&
          !state.data &&
          state.errorUpdateCount <= 3
        )
          return 1000 * state.errorUpdateCount
      }
      return 15_000
    },
    retry: false,
    gcTime: 0,
  })
  const stats = usage.isSuccess ? usage.data : undefined
  return (
    <section className="peer-usage" aria-label="Persistent peer traffic">
      <div className="telemetry-heading">
        <h3>Persistent traffic</h3>
        <div className="usage-actions">
          <select
            aria-label="Activity window"
            value={windowSeconds}
            onChange={(event) => setWindowSeconds(Number(event.target.value))}
          >
            <option value="60">Last minute</option>
            <option value="180">Last 3 minutes</option>
            <option value="900">Last 15 minutes</option>
            <option value="3600">Last hour</option>
          </select>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Refresh peer traffic"
            disabled={usage.isFetching}
            onClick={() => void usage.refetch()}
          >
            {usage.isFetching ? <Spinner /> : <RefreshCw />}
          </Button>
        </div>
      </div>
      <QueryFeedback
        label="Peer statistics"
        loading={usage.isPending}
        error={usage.error}
        onRetry={() => void usage.refetch()}
      />
      {stats && (
        <>
          <dl className="detail-grid usage-totals">
            <div>
              <dt>
                <ArrowDownLeft size={14} /> Received by server
              </dt>
              <dd>
                <strong>{formatBytes(stats.rx_bytes_total)}</strong>{' '}
                {formatRate(stats.rx_bytes_per_second)}
              </dd>
            </div>
            <div>
              <dt>
                <ArrowUpRight size={14} /> Sent by server
              </dt>
              <dd>
                <strong>{formatBytes(stats.tx_bytes_total)}</strong>{' '}
                {formatRate(stats.tx_bytes_per_second)}
              </dd>
            </div>
          </dl>
          <dl className="detail-grid usage-activity">
            <div>
              <dt>Last seen</dt>
              <dd>{timestamp(stats.last_seen_at)}</dd>
            </div>
            <div>
              <dt>Last recorded handshake</dt>
              <dd>{timestamp(stats.last_handshake_at)}</dd>
            </div>
            <div>
              <dt>Activity window</dt>
              <dd>
                <span
                  className={`activity-tag ${stats.recently_active ? 'recent' : ''}`}
                >
                  {stats.recently_active
                    ? 'Recently active'
                    : 'No recent activity'}
                </span>
              </dd>
            </div>
          </dl>
          <p className="telemetry-footnote">
            Totals follow this peer ID until revocation. The window applies to
            handshakes and received traffic. A dash means the rate is
            unavailable.
          </p>
        </>
      )}
    </section>
  )
}
