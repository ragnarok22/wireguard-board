import { lazy, Suspense, type ReactNode } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CopyButton, Spinner } from '@/components/ui/feedback'
import { downloadText } from '@/lib/client-config'

// A failed QR chunk must never hide the one-time configuration.
const ConfigQr = lazy(() =>
  import('./config-qr').catch(() => ({
    default: () => (
      <span>QR unavailable. Download or copy the configuration.</span>
    ),
  })),
)

export function ClientConfiguration({
  config,
  filename,
  ready = false,
  children,
}: {
  config: string
  filename: string
  ready?: boolean
  children?: ReactNode
}) {
  const showQr =
    ready &&
    !/<YOUR_(?:PRIVATE|PRESHARED)_KEY>/.test(config) &&
    new TextEncoder().encode(config).length <= 2048
  return (
    <>
      <div className={`config-preview ${showQr ? '' : 'config-pending'}`}>
        {showQr && (
          <div className="qr-panel">
            <Suspense fallback={<Spinner />}>
              <ConfigQr config={config} />
            </Suspense>
          </div>
        )}
        <pre tabIndex={0}>{config}</pre>
      </div>
      <div className="button-row">
        <Button onClick={() => downloadText(config, filename)}>
          <Download />
          Download .conf
        </Button>
        <CopyButton text={config} label="Copy config" />
        {children}
      </div>
    </>
  )
}
