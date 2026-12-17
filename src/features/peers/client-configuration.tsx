import type { ReactNode } from 'react'
import { Download } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/feedback'
import { downloadText } from '@/lib/client-config'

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
  const showQr = ready && !/<YOUR_(?:PRIVATE|PRESHARED)_KEY>/.test(config)
  return (
    <>
      <div className={`config-preview ${showQr ? '' : 'config-pending'}`}>
        {showQr && (
          <div className="qr-panel">
            <QRCodeSVG
              value={config}
              size={176}
              marginSize={2}
              level="M"
              title="WireGuard client configuration"
            />
            <span>Scan with the WireGuard app</span>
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
