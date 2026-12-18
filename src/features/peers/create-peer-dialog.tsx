import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Download, KeyRound, Plus, RefreshCw } from 'lucide-react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNotice, Spinner } from '@/components/ui/feedback'
import { api, ApiError, errorMessage } from '@/lib/api-client'
import { accessVerified } from '@/lib/api-protocol'
import type {
  CreatedPeer,
  Operation,
  PeerInput,
  ServerConnection,
} from '@/lib/api-types'
import { configFilename, downloadText } from '@/lib/client-config'
import { ClientConfiguration } from './client-configuration'
import { metadataChanges, metadataError } from '../../../shared/peer-fields'
import { PeerNameField, PeerNotesFields } from './peer-metadata'
import {
  refreshInventory,
  trackOperation,
  useOperation,
} from '@/hooks/use-operations'

type Attempt = { input: PeerInput; requestKey: string }

function creationTitle(
  created: CreatedPeer | undefined,
  status: Operation['status'] | undefined,
) {
  if (!created) return 'Add a peer'
  if (status === 'complete') {
    if (created.replayed) return 'Peer request recovered'
    return created.private_key && created.client_config
      ? 'Your peer is ready'
      : 'Finish the client profile'
  }
  if (status === 'cancelled') return 'Creation cancelled'
  return 'Peer application pending'
}

export function CreatePeerDialog({
  server,
  serverPublicKey,
  supportsPsk = true,
  supportsManagement,
  onClose,
}: {
  server: ServerConnection
  serverPublicKey?: string
  supportsPsk?: boolean
  supportsManagement?: boolean
  onClose: () => void
}) {
  const client = useQueryClient()
  const [name, setName] = useState('wireguard-client')
  const [publicKey, setPublicKey] = useState('')
  const [address, setAddress] = useState('')
  const [psk, setPsk] = useState('default')
  const [validation, setValidation] = useState('')
  const [attempt, setAttempt] = useState<Attempt>()
  const create = useMutation({
    mutationFn: ({ input, requestKey }: Attempt) =>
      api.createPeer(server, input, requestKey),
    retry: false,
    gcTime: 0,
    onSuccess: (created) => {
      if (created.operation.status === 'pending')
        trackOperation(client, server, {
          operation: created.operation,
          retryAfterMs: created.retryAfterMs,
        })
      else refreshInventory(client, server)
    },
  })
  const created = create.data
  const progress = useOperation(
    server,
    created
      ? { operation: created.operation, retryAfterMs: created.retryAfterMs }
      : undefined,
  )
  const status = progress.data?.operation.status ?? created?.operation.status
  const config = created?.client_config

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setValidation('')
    const key = publicKey.trim()
    if (key && !/^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/.test(key)) {
      setValidation('Enter a canonical 44-character WireGuard public key.')
      return
    }
    if (key && (key === serverPublicKey || /^A{43}=$/.test(key))) {
      setValidation(
        'Use the device’s nonzero public key. The server’s own key cannot be used for a peer.',
      )
      return
    }
    if (address.trim() && !z.ipv4().safeParse(address.trim()).success) {
      setValidation('Enter one bare IPv4 address, without a CIDR suffix.')
      return
    }
    const input: PeerInput = key
      ? { key_mode: 'external', public_key: key }
      : { key_mode: 'generated' }
    if (supportsManagement) {
      const metadata = metadataChanges(new FormData(event.currentTarget))
      if (!metadata.success) return setValidation(metadataError)
      Object.assign(input, metadata.data)
    }
    if (address.trim()) input.address = address.trim()
    if (supportsPsk && psk !== 'default') input.use_psk = psk === 'enabled'
    const next = { input, requestKey: crypto.randomUUID() }
    setAttempt(next)
    create.mutate(next)
  }

  return (
    <Dialog
      title={creationTitle(created, status)}
      description={`Create a device configuration on ${server.name}.`}
      onClose={onClose}
      busy={create.isPending}
      wide={!!config}
    >
      {!created ? (
        <form className="dialog-body" onSubmit={submit}>
          <fieldset disabled={create.isPending || !!attempt}>
            {supportsManagement && <PeerNameField />}
            <label className="field">
              Configuration filename
              <input
                required
                maxLength={64}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. work-laptop"
              />
              <span className="field-hint">
                Used for the download. The API identifies peers by UUID.
              </span>
            </label>
            <div className="notice notice-subtle">
              <KeyRound size={18} />
              <span>
                Leave the advanced fields empty to generate a key pair and
                assign a free address.
              </span>
            </div>
            <details className="advanced">
              <summary>Advanced options</summary>
              <div className="advanced-fields">
                {supportsManagement && <PeerNotesFields />}
                <label className="field">
                  <span>
                    Public key <span className="optional">optional</span>
                  </span>
                  <input
                    value={publicKey}
                    onChange={(event) => setPublicKey(event.target.value)}
                    autoComplete="off"
                    placeholder="Use your own public key"
                  />
                  <span className="field-hint">
                    Keep the private key on your device. Add it locally before
                    importing the profile.
                  </span>
                </label>
                {supportsPsk && (
                  <label className="field">
                    Preshared key (PSK)
                    <select
                      value={psk}
                      onChange={(event) => setPsk(event.target.value)}
                    >
                      <option value="default">Server default</option>
                      <option value="enabled">Enable PSK</option>
                      <option value="disabled">Disable PSK</option>
                    </select>
                    <span className="field-hint">
                      A PSK adds a shared secret to the key pair. Save it from
                      the first response, even with your own public key.
                    </span>
                  </label>
                )}
                <label className="field">
                  <span>
                    VPN address <span className="optional">optional</span>
                  </span>
                  <input
                    value={address}
                    onChange={(event) => setAddress(event.target.value)}
                    placeholder="10.13.13.10"
                  />
                  <span className="field-hint">
                    One bare IPv4 address inside the server pool. Leave empty
                    for automatic allocation.
                  </span>
                </label>
              </div>
            </details>
          </fieldset>
          {validation && <ErrorNotice message={validation} />}
          <CreatePeerActions
            pending={create.isPending}
            error={create.error}
            attempt={attempt}
            onRetry={(request) => create.mutate(request)}
            onEdit={() => {
              setAttempt(undefined)
              create.reset()
            }}
            onClose={onClose}
          />
        </form>
      ) : (
        <CreatedPeerResult
          created={created}
          status={status}
          progress={progress}
          attempt={attempt}
          name={name}
          onClose={onClose}
        />
      )}
    </Dialog>
  )
}

function CreatePeerActions({
  pending,
  error,
  attempt,
  onRetry,
  onEdit,
  onClose,
}: {
  pending: boolean
  error: Error | null
  attempt: Attempt | undefined
  onRetry: (request: Attempt) => void
  onEdit: () => void
  onClose: () => void
}) {
  const rejected =
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    ![408, 429].includes(error.status)
  return (
    <>
      {error && (
        <ErrorNotice
          message={
            rejected
              ? errorMessage(error)
              : `${errorMessage(error)} Retry this same request to recover its peer and operation identity. One-time credentials cannot be recovered if the first response was lost.`
          }
        />
      )}
      <div className="dialog-actions">
        <Button variant="outline" disabled={pending} onClick={onClose}>
          Cancel
        </Button>
        {rejected ? (
          <Button onClick={onEdit}>Edit request</Button>
        ) : attempt && error ? (
          <Button disabled={pending} onClick={() => onRetry(attempt)}>
            <RefreshCw />
            Retry same request
          </Button>
        ) : (
          <Button type="submit" disabled={pending}>
            {pending ? <Spinner /> : <Plus />}
            {pending ? 'Creating peer…' : 'Create peer'}
          </Button>
        )}
      </div>
    </>
  )
}

function CreatedPeerResult({
  created,
  status,
  progress,
  attempt,
  name,
  onClose,
}: {
  created: CreatedPeer
  status: Operation['status'] | undefined
  progress: ReturnType<typeof useOperation>
  attempt: Attempt | undefined
  name: string
  onClose: () => void
}) {
  return (
    <div className="dialog-body">
      <div className="created-summary">
        <span
          className={`status-badge ${status === 'complete' ? 'tone-ok' : 'tone-idle'}`}
        >
          {status === 'complete'
            ? 'Peer created'
            : status === 'cancelled'
              ? 'Creation cancelled'
              : 'Application pending'}
        </span>
        <code>{created.peer.address}/32</code>
        {created.peer.psk_enabled !== undefined && (
          <span className="activity-tag">
            PSK {created.peer.psk_enabled ? 'on' : 'off'}
          </span>
        )}
      </div>
      {status === 'complete' &&
        created.replayed &&
        !accessVerified(created.peer, 'resume') && (
          <div className="notice">
            The original creation completed.{' '}
            {created.peer.state === 'active'
              ? 'The live WireGuard state is unverified.'
              : `The peer is now ${created.peer.state}.`}{' '}
            Check peer details before using this tunnel.
          </div>
        )}
      {status === 'pending' && (
        <div className="notice" role="status">
          <Spinner />
          <span>
            Save any credentials now. Wait until the operation is complete
            before importing or activating this tunnel. The backend is retrying
            application.
            {progress.data?.operation.error &&
              ` Last error: ${progress.data.operation.error}`}
          </span>
        </div>
      )}
      {status === 'cancelled' && (
        <ErrorNotice message="This creation was superseded by deletion. Do not activate this configuration." />
      )}
      {progress.error && (
        <>
          <ErrorNotice message={errorMessage(progress.error)} />
          <Button
            variant="outline"
            onClick={() => {
              void progress.refetch()
            }}
          >
            Check operation
          </Button>
        </>
      )}
      {status !== 'cancelled' && (
        <CreatedPeerConfiguration
          created={created}
          status={status}
          attempt={attempt}
          name={name}
        />
      )}
      <details className="advanced">
        <summary>Peer identity</summary>
        <code className="full-key">{created.peer.id}</code>
        <code className="full-key">{created.peer.public_key}</code>
        <code className="full-key">Operation: {created.operation.id}</code>
      </details>
      <div className="dialog-actions">
        <Button variant="outline" onClick={onClose}>
          Done
        </Button>
      </div>
    </div>
  )
}

function CreatedPeerConfiguration({
  created,
  status,
  attempt,
  name,
}: {
  created: CreatedPeer
  status: Operation['status'] | undefined
  attempt: Attempt | undefined
  name: string
}) {
  const config = created.client_config
  const external = attempt?.input.key_mode === 'external'
  if (!external && (created.replayed || !config)) {
    return (
      <ErrorNotice message="The one-time private key is no longer available. Revoke this peer, wait for completed revocation, then create a replacement with a new request key." />
    )
  }
  if (external && created.peer.psk_enabled && (created.replayed || !config)) {
    return (
      <ErrorNotice message="The one-time preshared key is unavailable. If you lost it, wait for the peer to become active, then disable the PSK and prepare a replacement in peer details. Keep your device’s private key." />
    )
  }
  if (config) {
    return (
      <>
        <div className="notice">
          <KeyRound size={18} />
          <span>
            {external
              ? 'Save this one-time preshared key before closing. Replace <YOUR_PRIVATE_KEY> locally with your device’s private key before importing.'
              : `Save this configuration before closing. The API returns the private key${created.peer.psk_enabled ? ' and preshared key' : ''} only once.`}
          </span>
        </div>
        <ClientConfiguration
          config={config}
          filename={configFilename(name)}
          ready={!external && !!created.private_key && status === 'complete'}
        >
          <Button
            variant="outline"
            onClick={() =>
              downloadText(
                JSON.stringify(created, null, 2),
                configFilename(name).replace('.conf', '-keys.json'),
              )
            }
          >
            <Download />
            Save creation response
          </Button>
        </ClientConfiguration>
      </>
    )
  }
  return (
    <div className="notice">
      Your peer uses the public key you provided. Configure its private key on
      your device using the configuration template in peer details.
    </div>
  )
}
