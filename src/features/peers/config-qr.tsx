import { QRCodeSVG } from 'qrcode.react'

export default function ConfigQr({ config }: { config: string }) {
  return (
    <>
      <QRCodeSVG
        value={config}
        size={176}
        marginSize={2}
        level="M"
        title="WireGuard client configuration"
      />
      <span>Scan with the WireGuard app</span>
    </>
  )
}
