import { AlertCircle, Check, Copy, LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import { Button } from './button'

export function ErrorNotice({ message }: { message: string }) {
  return (
    <div className="notice notice-error" role="alert">
      <AlertCircle size={18} />
      <span>{message}</span>
    </div>
  )
}

export function Spinner() {
  return <LoaderCircle size={16} className="spin" aria-hidden="true" />
}

export function CopyButton({
  text,
  label = 'Copy',
  iconOnly = false,
}: {
  text: string
  label?: string
  iconOnly?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setError(false)
    } catch {
      setError(true)
    }
  }
  if (iconOnly)
    return (
      <button
        type="button"
        className="icon-button"
        aria-label={copied ? 'Copied' : error ? 'Copy unavailable' : label}
        title={error ? 'Copy unavailable. Select the text instead.' : label}
        onClick={copy}
      >
        {copied ? <Check size={15} /> : <Copy size={15} />}
      </button>
    )
  return (
    <span className="copy-control">
      <Button variant="outline" onClick={copy}>
        {copied ? <Check /> : <Copy />}
        {copied ? 'Copied' : label}
      </Button>
      {error && (
        <span role="alert" className="field-error">
          Copy unavailable. Select the text below instead.
        </span>
      )}
    </span>
  )
}
