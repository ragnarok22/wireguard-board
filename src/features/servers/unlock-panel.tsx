import { useState } from 'react'
import { LockKeyhole, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ErrorNotice, Spinner } from '@/components/ui/feedback'
import { errorMessage } from '@/lib/api-client'
import type { ServerConnection } from '@/lib/api-types'
import { useConnectionTest } from '@/hooks/use-connection-test'

export function UnlockPanel({
  server,
  onUnlock,
}: {
  server: ServerConnection
  onUnlock: (server: ServerConnection) => void
}) {
  const [token, setToken] = useState('')
  const [validation, setValidation] = useState('')
  const connection = useConnectionTest(onUnlock)
  const error =
    validation || (connection.error && errorMessage(connection.error))

  return (
    <section className="locked-panel" aria-labelledby="locked-heading">
      <span className="locked-icon">
        <LockKeyhole size={24} />
      </span>
      <div className="locked-copy">
        <h2 id="locked-heading">Server locked</h2>
        <p>Enter the API token to manage peers.</p>
      </div>
      <form
        className="unlock-form"
        onSubmit={(event) => {
          event.preventDefault()
          setValidation('')
          if (!token.trim()) {
            setValidation('Enter the API token.')
            return
          }
          connection.mutate({
            ...server,
            token: token.trim(),
            session: crypto.randomUUID(),
          })
        }}
      >
        <input
          type="password"
          aria-label="API token"
          autoComplete="off"
          placeholder="X-API-Token"
          value={token}
          disabled={connection.isPending}
          onChange={(event) => setToken(event.target.value)}
        />
        <Button type="submit" disabled={connection.isPending}>
          {connection.isPending && <Spinner />}
          {connection.isPending ? 'Unlocking…' : 'Unlock'}
        </Button>
      </form>
      {error && <ErrorNotice message={error} />}
      <span className="locked-meta">
        <ShieldCheck size={13} />
        Token kept in memory for this session only
      </span>
    </section>
  )
}
