import { useState } from 'react'
import {
  ArrowRight,
  ArrowUpDown,
  CheckCircle2,
  ExternalLink,
  Info,
  LockKeyhole,
  Moon,
  Plus,
  Server,
  Settings2,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ServerConnection } from '@/lib/api-types'
import { useServerRegistry } from '@/hooks/use-server-registry'
import { useServerStatus } from '@/hooks/use-server-status'
import { useTheme } from '@/hooks/use-theme'
import { ServerForm } from '@/features/servers/server-form'
import { ServerTransferDialog } from '@/features/servers/server-transfer-dialog'
import { UnlockPanel } from '@/features/servers/unlock-panel'
import { ServerDashboard } from '@/features/dashboard/server-dashboard'
import { ServerHeading } from '@/features/dashboard/server-heading'
import { VersionIndicator } from '@/components/version-indicator'
import { AboutDialog, apiDocsUrl } from '@/components/about-dialog'
import { BrandMark } from '@/components/brand-mark'
import './app.css'

function hostOf(url: string) {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

function ServerItem({
  server,
  selected,
  onSelect,
}: {
  server: ServerConnection
  selected: boolean
  onSelect: () => void
}) {
  const status = useServerStatus(server)
  return (
    <button
      className={`server-nav-item ${selected ? 'selected' : ''}`}
      aria-current={selected ? 'page' : undefined}
      onClick={onSelect}
    >
      <span className={`status-dot tone-${status.tone}`} />
      <span className="server-nav-text">
        <strong>{server.name}</strong>
        <small>
          {status.label} <span className="mono">· {hostOf(server.url)}</span>
        </small>
        <small>
          <VersionIndicator project="api" version={status.version} compact />
        </small>
      </span>
    </button>
  )
}

type Dialogs =
  | { kind: 'server'; server?: ServerConnection }
  | { kind: 'transfer' }
  | { kind: 'about' }
  | null

export default function App() {
  const registry = useServerRegistry()
  const theme = useTheme()
  const [dialog, setDialog] = useState<Dialogs>(null)
  const [notice, setNotice] = useState('')
  const selected = registry.selected
  const openSettings = (server: ServerConnection) =>
    setDialog({ kind: 'server', server })
  const themeLabel =
    theme.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <aside className="sidebar" aria-label="Workspace navigation">
        <div className="sidebar-brand">
          <a className="brand" href="./">
            <BrandMark />
            <span>
              WireGuard <span className="brand-subtitle">Board</span>
            </span>
          </a>
          <button
            className="icon-button bordered"
            aria-label={themeLabel}
            title={themeLabel}
            onClick={theme.toggle}
          >
            {theme.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>
        <div className="sidebar-section">
          <div className="sidebar-section-label">
            Servers
            <button
              className="icon-button"
              aria-label="Add server"
              onClick={() => setDialog({ kind: 'server' })}
            >
              <Plus size={16} />
            </button>
          </div>
          <nav className="server-list" aria-label="Servers">
            {registry.servers.map((server) => (
              <ServerItem
                key={`${server.id}:${server.session}`}
                server={server}
                selected={server.id === registry.selectedId}
                onSelect={() => {
                  registry.select(server.id)
                  setNotice('')
                }}
              />
            ))}
            {registry.servers.length === 0 && (
              <p className="sidebar-empty">Your servers will appear here.</p>
            )}
          </nav>
        </div>
        <div className="sidebar-bottom">
          <button
            className="sidebar-link"
            aria-label="Import / export servers"
            onClick={() => setDialog({ kind: 'transfer' })}
          >
            <ArrowUpDown size={14} />
            Import / export
          </button>
          <div className="sidebar-links">
            <a
              className="sidebar-link"
              href={apiDocsUrl}
              target="_blank"
              rel="noreferrer"
            >
              API docs
              <ExternalLink size={13} />
            </a>
            <button
              className="sidebar-link"
              aria-label="About WireGuard Board"
              onClick={() => setDialog({ kind: 'about' })}
            >
              <Info size={14} />
              About
            </button>
          </div>
          <div className="sidebar-version">
            <VersionIndicator project="board" version={__BOARD_VERSION__} />
          </div>
        </div>
      </aside>
      <main id="main-content" tabIndex={-1}>
        {registry.warning && (
          <div className="notice" role="status">
            {registry.warning}
          </div>
        )}
        {notice && (
          <div className="notice notice-success" role="status">
            <CheckCircle2 size={18} />
            <span>{notice}</span>
            <button
              className="icon-button"
              aria-label="Dismiss notification"
              onClick={() => setNotice('')}
            >
              <X size={16} />
            </button>
          </div>
        )}
        {selected ? (
          selected.token ? (
            <ServerDashboard
              key={`${selected.id}:${selected.session}`}
              server={selected}
              onSettings={() => openSettings(selected)}
              onLock={() => {
                registry.lock(selected.id)
                setNotice(
                  'Server locked. Its API token has been cleared from the active connection.',
                )
              }}
              onNotice={setNotice}
            />
          ) : (
            <>
              <ServerHeading
                name={selected.name}
                status={{ label: 'Locked', tone: 'idle' }}
                meta={<span className="mono">{selected.url}</span>}
                actions={
                  <Button
                    variant="outline"
                    onClick={() => openSettings(selected)}
                  >
                    <Settings2 />
                    Settings
                  </Button>
                }
              />
              <UnlockPanel
                key={`${selected.id}:${selected.session}`}
                server={selected}
                onUnlock={(server) => {
                  registry.save(server)
                  setNotice(`Connected to ${server.name}.`)
                  // The unlock form unmounts; keep focus inside the page.
                  document.getElementById('main-content')?.focus()
                }}
              />
            </>
          )
        ) : (
          <Welcome onAdd={() => setDialog({ kind: 'server' })} />
        )}
      </main>
      {dialog?.kind === 'server' && (
        <ServerForm
          server={dialog.server}
          servers={registry.servers}
          onSave={(server) => {
            registry.save(server)
            setNotice(`Connected to ${server.name}.`)
          }}
          onRemove={(id) => {
            registry.remove(id)
            setNotice('Server connection removed from this workspace.')
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === 'transfer' && (
        <ServerTransferDialog
          servers={registry.servers}
          onClose={() => setDialog(null)}
          onImport={(metadata) => {
            const result = registry.importServers(metadata)
            setNotice(
              `Imported ${result.added} ${result.added === 1 ? 'server' : 'servers'}; skipped ${result.skipped} existing ${result.skipped === 1 ? 'URL' : 'URLs'}. New connections are locked.`,
            )
          }}
        />
      )}
      {dialog?.kind === 'about' && (
        <AboutDialog server={selected} onClose={() => setDialog(null)} />
      )}
    </div>
  )
}

function Welcome({ onAdd }: { onAdd: () => void }) {
  return (
    <>
      <header className="page-heading">
        <div>
          <h1>A home for your connections.</h1>
          <p className="page-subtitle">
            Manage your WireGuard servers from one quiet corner of the web.
          </p>
        </div>
      </header>
      <section className="welcome-panel" aria-labelledby="welcome-heading">
        <span className="locked-icon">
          <Server size={24} />
        </span>
        <div className="locked-copy">
          <h2 id="welcome-heading">Start with a server</h2>
          <p>
            Add a WireGuard API connection to see your peers, create
            configurations and keep everything in reach.
          </p>
        </div>
        <Button onClick={onAdd}>
          <Plus />
          Add your first server
          <ArrowRight />
        </Button>
        <span className="locked-meta">
          <LockKeyhole size={13} />
          Session-only tokens
          <span aria-hidden="true">·</span>
          <ShieldCheck size={13} />
          Multiple servers
        </span>
      </section>
      <ol className="getting-started">
        <li>
          <span>01</span>
          <strong>Connect a server</strong>
          <p>Give it a name, API URL and token.</p>
        </li>
        <li>
          <span>02</span>
          <strong>Add your devices</strong>
          <p>Create a peer with one simple action.</p>
        </li>
        <li>
          <span>03</span>
          <strong>Take your config</strong>
          <p>Download a file or scan its QR code.</p>
        </li>
      </ol>
    </>
  )
}
