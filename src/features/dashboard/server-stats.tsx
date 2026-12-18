import { ArrowDownLeft, ArrowUpRight, Radio, Users } from 'lucide-react'
import type { VpnStats } from '@/lib/api-types'
import { formatBytes, formatRate, windowLabel } from '@/lib/formatters'

const waiting = 'Waiting for VPN telemetry'

export function ServerStats({ stats }: { stats?: VpnStats }) {
  const cards = [
    {
      label: 'Peers',
      value: stats?.peers.registered ?? '—',
      description: stats
        ? `${stats.peers.active} active · ${stats.peers.pending} pending${stats.peers.suspended ? ` · ${stats.peers.suspended} suspended` : ''}`
        : waiting,
      icon: Users,
    },
    {
      label: 'Handshakes',
      value: stats?.handshakes.recent ?? '—',
      description: stats
        ? `Last ${windowLabel(stats.handshakes.window_seconds)}`
        : waiting,
      icon: Radio,
    },
    {
      label: 'Received',
      value: formatRate(stats?.traffic.rx_bytes_per_second),
      description: stats
        ? `${formatBytes(stats.traffic.rx_bytes)} received by server`
        : waiting,
      icon: ArrowDownLeft,
    },
    {
      label: 'Sent',
      value: formatRate(stats?.traffic.tx_bytes_per_second),
      description: stats
        ? `${formatBytes(stats.traffic.tx_bytes)} sent by server`
        : waiting,
      icon: ArrowUpRight,
    },
  ]
  return (
    <div className="stat-grid">
      {cards.map(({ label, value, description, icon: Icon }) => (
        <div key={label} className="stat-card">
          <div className="stat-label">
            <Icon size={15} aria-hidden="true" />
            {label}
          </div>
          <strong>{value}</strong>
          <span>{description}</span>
        </div>
      ))}
    </div>
  )
}
