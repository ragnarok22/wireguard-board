import { Network } from 'lucide-react'

export function BrandMark({ size = 18 }: { size?: number }) {
  return (
    <span className="brand-mark">
      <Network size={size} strokeWidth={2} aria-hidden="true" />
    </span>
  )
}
