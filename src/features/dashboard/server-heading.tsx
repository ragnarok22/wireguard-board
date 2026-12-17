import type { ReactNode } from 'react'
import type { ServerTone } from '@/hooks/use-server-status'

export function StatusPill({
  label,
  tone,
}: {
  label: string
  tone: ServerTone
}) {
  return (
    <span className={`status-badge tone-${tone}`}>
      <span className="status-dot" />
      {label}
    </span>
  )
}

export function ServerHeading({
  name,
  status,
  meta,
  actions,
}: {
  name: string
  status: { label: string; tone: ServerTone }
  meta: ReactNode
  actions: ReactNode
}) {
  return (
    <header className="page-heading">
      <section className="server-identity" aria-label="Server connection">
        <div className="title-row">
          <h1>{name}</h1>
          <StatusPill {...status} />
        </div>
        <div className="server-meta">{meta}</div>
      </section>
      <div className="heading-actions">{actions}</div>
    </header>
  )
}
