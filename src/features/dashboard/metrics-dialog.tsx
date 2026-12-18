import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { CopyButton, ErrorNotice, Spinner } from '@/components/ui/feedback'
import { api, errorMessage, serverQueryKey } from '@/lib/api-client'
import type { ServerConnection } from '@/lib/api-types'
import { downloadText } from '@/lib/client-config'

const networkMetrics = [
  ['interface_mtu_bytes', 'Interface MTU (bytes)'],
  ['netns_ipv4_forwarded_datagrams_total', 'Forwarded datagrams'],
  ['netns_ipv4_fragmentations_total', 'IPv4 fragmentations'],
  ['netns_ipv4_fragmentation_failures_total', 'Fragmentation failures'],
  ['netns_ipv4_fragments_created_total', 'Fragments created'],
  ['netns_ipv4_reassembly_failures_total', 'Reassembly failures'],
  ['netns_tcp_retransmitted_segments_total', 'Local TCP retransmissions'],
] as const

function NetworkMetrics({ text }: { text: string }) {
  // The API exports these series without labels. Preserve the raw scrape below.
  const values = new Map<string, number>()
  for (const line of text.split('\n')) {
    const match =
      /^wireguard_(interface_mtu_bytes|netns_\w+|suspended_peers(?:_present)?)\s+(\S+)\s*$/.exec(
        line,
      )
    if (!match) continue
    const value = Number(match[2])
    if (Number.isInteger(value) && value >= 0) values.set(match[1], value)
  }
  if (!values.size) return null
  return (
    <section className="network-metrics" aria-label="Network metrics">
      <div className="telemetry-heading">
        <h3>Network namespace</h3>
        <span>
          {values.get('netns_stats_available') === 1
            ? 'Counters available'
            : 'Partial counters'}
        </span>
      </div>
      <dl className="telemetry-details">
        {values.has('suspended_peers') && (
          <div>
            <dt>Suspended / still on interface</dt>
            <dd>
              {values.get('suspended_peers')} /{' '}
              {values.get('suspended_peers_present') ?? '—'}
            </dd>
          </div>
        )}
        {networkMetrics.map(([name, label]) => (
          <div key={name}>
            <dt>{label}</dt>
            <dd>{values.get(name)?.toLocaleString('en') ?? '—'}</dd>
          </div>
        ))}
      </dl>
      <p className="telemetry-footnote">
        Counters reset when the namespace is recreated. TCP retransmissions
        cover local sockets only.
      </p>
    </section>
  )
}

export function MetricsDialog({
  server,
  onClose,
}: {
  server: ServerConnection
  onClose: () => void
}) {
  const metrics = useQuery({
    queryKey: [...serverQueryKey(server), 'metrics'],
    queryFn: ({ signal }) => api.metrics(server, signal),
    retry: false,
    gcTime: 0,
  })
  return (
    <Dialog
      title="Prometheus metrics"
      description={`Current exposition from ${server.name}.`}
      wide
      onClose={onClose}
    >
      <div className="dialog-body">
        <div className="notice">
          This snapshot contains gauges and cumulative counters. NaN and -1
          indicate unavailable observations or pending counts.
        </div>
        {metrics.isPending && (
          <div className="loading-inline">
            <Spinner />
            Loading metrics…
          </div>
        )}
        {metrics.error && <ErrorNotice message={errorMessage(metrics.error)} />}
        {metrics.isSuccess && (
          <>
            <NetworkMetrics text={metrics.data} />
            <div className="button-row">
              <CopyButton text={metrics.data} label="Copy metrics" />
              <Button
                variant="outline"
                onClick={() =>
                  downloadText(metrics.data!, 'wireguard-metrics.txt')
                }
              >
                Download metrics
              </Button>
            </div>
            <pre tabIndex={0}>{metrics.data}</pre>
          </>
        )}
        <div className="dialog-actions">
          <Button
            variant="outline"
            disabled={metrics.isFetching}
            onClick={() => {
              void metrics.refetch()
            }}
          >
            Refresh metrics
          </Button>
          <Button onClick={onClose}>Done</Button>
        </div>
      </div>
    </Dialog>
  )
}
