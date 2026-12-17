import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { KeyRound, ShieldCheck } from 'lucide-react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { CopyButton, ErrorNotice, Spinner } from '@/components/ui/feedback'
import { peerQueryKey, recordPskChange } from '@/hooks/use-operations'
import { api, errorMessage } from '@/lib/api-client'
import {
  pskPreparationSchema,
  type Peer,
  type ServerConnection,
} from '@/lib/api-types'
import { ClientConfiguration } from './client-configuration'

type PskDialogProps = {
  server: ServerConnection
  peer: Peer
  onBack: () => void
  onClose: () => void
  onChanged: (message: string) => void
}

function usePskActions({ server, peer, onChanged }: PskDialogProps) {
  const client = useQueryClient()
  const refresh = () => {
    void client.invalidateQueries({
      queryKey: peerQueryKey(server, peer.id),
      exact: true,
    })
  }
  const prepare = useMutation({
    mutationFn: () => api.preparePsk(server, peer.id),
    retry: false,
    gcTime: 0,
    onError: refresh,
  })
  const change = useMutation({
    mutationFn: (id: string | null) =>
      id === null
        ? api.disablePsk(server, peer.id)
        : api.activatePsk(server, peer.id, id),
    retry: false,
    gcTime: 0,
    onError: refresh,
    onSuccess: async (result) => {
      await recordPskChange(client, server, result)
      onChanged(
        !result.peer.applied
          ? ''
          : result.peer.psk_enabled
            ? 'PSK enabled. Switch to the updated client profile and verify a fresh handshake.'
            : peer.psk_enabled
              ? 'PSK disabled. Remove PresharedKey from the client profile.'
              : 'Preparation discarded. The peer has no PSK.',
      )
    },
  })
  return { prepare, change, busy: prepare.isPending || change.isPending }
}

function PreparedProfile({
  prepared,
  address,
}: {
  prepared: z.infer<typeof pskPreparationSchema>
  address: string
}) {
  return (
    <>
      <div className="notice">
        <KeyRound size={18} />
        <span>
          Save this one-time configuration and its preparation ID before
          leaving. Replace &lt;YOUR_PRIVATE_KEY&gt; locally, or add the
          PresharedKey line to the existing client’s [Peer] section.
        </span>
      </div>
      <ClientConfiguration
        config={prepared.client_config}
        filename={`peer-${address}-psk.conf`}
      />
      <div className="field">
        Preparation ID
        <code className="full-key">{prepared.preparation_id}</code>
        <CopyButton
          text={prepared.preparation_id}
          label="Copy preparation ID"
        />
      </div>
    </>
  )
}

export function PskDialog(props: PskDialogProps) {
  const { server, peer, onBack, onClose } = props
  const [saved, setSaved] = useState(false)
  const [previousId, setPreviousId] = useState('')
  const [confirmRemoval, setConfirmRemoval] = useState(false)
  const { prepare, change, busy } = usePskActions(props)
  const prepared = prepare.data
  const preparationId = prepared?.preparation_id ?? previousId.trim()
  const validId =
    pskPreparationSchema.shape.preparation_id.safeParse(preparationId).success
  const removal = peer.psk_enabled ? 'Disable PSK' : 'Discard preparation'
  const canChange = peer.state === 'active' && peer.psk_enabled !== undefined
  const disabled = busy || !canChange
  const setup = !confirmRemoval && !peer.psk_enabled

  return (
    <Dialog
      title={confirmRemoval ? `${removal}?` : 'Preshared key (PSK)'}
      description={`${peer.address}/32 · ${server.name}`}
      onClose={onClose}
      busy={busy}
      wide={!!prepared && setup}
    >
      <div className="dialog-body">
        {!canChange && (
          <ErrorNotice message="Only active peers can change their PSK." />
        )}
        {confirmRemoval ? (
          <div className="notice notice-error">
            {peer.psk_enabled
              ? 'New handshakes will fail until you also remove PresharedKey from the client. Keep a separate management connection open.'
              : 'This invalidates the prepared key and its ID. If another administrator has activated it, this action also disables the active PSK.'}
          </div>
        ) : peer.psk_enabled ? (
          <div className="notice notice-success">
            <ShieldCheck size={18} />
            <span>
              This peer uses a preshared key. The API cannot show it again. To
              replace a lost key, disable it first, then prepare a new one.
            </span>
          </div>
        ) : (
          <>
            {prepared ? (
              <PreparedProfile prepared={prepared} address={peer.address} />
            ) : (
              <>
                <p>
                  Prepare a one-time client profile. The current tunnel keeps
                  working until you activate the key.
                </p>
                <Button
                  disabled={disabled || !!preparationId}
                  onClick={() => prepare.mutate()}
                >
                  {prepare.isPending ? <Spinner /> : <KeyRound />} Prepare PSK
                </Button>
                {prepare.error && (
                  <ErrorNotice message={errorMessage(prepare.error)} />
                )}
                <label className="field">
                  Already prepared? Enter the preparation ID
                  <input
                    value={previousId}
                    onChange={(event) => {
                      setPreviousId(event.target.value)
                      setSaved(false)
                      change.reset()
                    }}
                    disabled={busy}
                    autoComplete="off"
                    placeholder="Preparation UUID"
                  />
                  {preparationId && !validId && (
                    <span className="field-error">Enter a valid UUID.</span>
                  )}
                  <span className="field-hint">
                    If you lost the one-time configuration, discard the
                    preparation and prepare another.
                  </span>
                </label>
              </>
            )}
            {validId && (
              <>
                <div className="notice">
                  Use a separate management connection. After activation, new
                  handshakes require the same PSK on the client.
                </div>
                <label className="psk-confirm">
                  <input
                    type="checkbox"
                    checked={saved}
                    disabled={busy}
                    onChange={(event) => setSaved(event.target.checked)}
                  />
                  I saved the updated profile and am ready to switch.
                </label>
              </>
            )}
          </>
        )}
        {change.error && <ErrorNotice message={errorMessage(change.error)} />}
        <div className="dialog-actions">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (!confirmRemoval) return onBack()
              setConfirmRemoval(false)
              change.reset()
            }}
          >
            {confirmRemoval ? 'Cancel' : 'Back to peer'}
          </Button>
          <Button
            variant="destructive"
            disabled={disabled}
            onClick={() => {
              if (confirmRemoval) change.mutate(null)
              else {
                change.reset()
                setConfirmRemoval(true)
              }
            }}
          >
            {change.isPending && confirmRemoval && <Spinner />}
            {removal}
          </Button>
          {setup && validId && (
            <Button
              disabled={!saved || disabled}
              onClick={() => change.mutate(preparationId)}
            >
              {change.isPending ? <Spinner /> : <ShieldCheck />} Activate PSK
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  )
}
