import { ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { VersionIndicator } from '@/components/version-indicator'
import { BrandMark } from '@/components/brand-mark'
import { useServerStatus } from '@/hooks/use-server-status'
import type { ServerConnection } from '@/lib/api-types'

export const apiDocsUrl = 'https://github.com/ragnarok22/wireguard-api#usage'

function ServerApiVersion({ server }: { server: ServerConnection }) {
  const status = useServerStatus(server)
  return <VersionIndicator project="api" version={status.version} />
}

export function AboutDialog({
  server,
  onClose,
}: {
  server?: ServerConnection
  onClose: () => void
}) {
  return (
    <Dialog
      title="About WireGuard Board"
      description="One board for all your WireGuard servers."
      onClose={onClose}
    >
      <div className="dialog-body">
        <div className="about-hero" aria-hidden="true">
          <BrandMark size={26} />
        </div>
        <dl className="about-rows">
          <div>
            <dt>Board</dt>
            <dd>
              <VersionIndicator project="board" version={__BOARD_VERSION__} />
            </dd>
          </div>
          <div>
            <dt>Server API</dt>
            <dd>
              {server?.token ? (
                <ServerApiVersion server={server} />
              ) : (
                <span className="version-note">
                  {server ? 'Unlock the server to check' : 'No server selected'}
                </span>
              )}
            </dd>
          </div>
        </dl>
        <div className="dialog-actions dialog-actions-split">
          <Button variant="outline" asChild>
            <a href={apiDocsUrl} target="_blank" rel="noreferrer">
              <ExternalLink />
              API docs
            </a>
          </Button>
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
    </Dialog>
  )
}
