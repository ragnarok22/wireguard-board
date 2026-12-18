import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { KeyRound, ShieldCheck } from 'lucide-react'
import type { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { CopyButton, ErrorNotice, Spinner } from '@/components/ui/feedback'
import { peerQueryKey, recordPeerChange } from '@/hooks/use-operations'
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
  const [saved, setSaved] = useState(false)
  const [previousId, setPreviousId] = useState('')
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
      await recordPeerChange(client, server, result)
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
  const busy = prepare.isPending || change.isPending
  const canChange = peer.state === 'active' && peer.psk_enabled !== undefined
  const id = pskPreparationSchema.shape.preparation_id.safeParse(
    prepare.data?.preparation_id ?? previousId.trim(),
  )
  function updateId(value: string) {
    setPreviousId(value)
    setSaved(false)
    change.reset()
  }
  return {
    prepare,
    change,
    busy,
    canChange,
    disabled: busy || !canChange,
    saved,
    setSaved,
    previousId,
    updateId,
    preparationId: id.data,
  }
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

function PskSetup({
  address,
  actions,
}: {
  address: string
  actions: ReturnType<typeof usePskActions>
}) {
  const {
    prepare,
    previousId,
    updateId,
    disabled,
    preparationId,
    saved,
    setSaved,
  } = actions
  return (
    <>
      {prepare.data ? (
        <PreparedProfile prepared={prepare.data} address={address} />
      ) : (
        <>
          <p>
            Prepare a one-time client profile. The current tunnel keeps working
            until you activate the key.
          </p>
          <Button
            disabled={disabled || !!previousId.trim()}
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
              onChange={(event) => updateId(event.target.value)}
              disabled={disabled}
              autoComplete="off"
              placeholder="Preparation UUID"
            />
            {previousId.trim() && !preparationId && (
              <span className="field-error">Enter a valid UUID.</span>
            )}
            <span className="field-hint">
              If you lost the one-time configuration, discard the preparation
              and prepare another.
            </span>
          </label>
        </>
      )}
      {preparationId && (
        <>
          <div className="notice">
            Use a separate management connection. After activation, new
            handshakes require the same PSK on the client.
          </div>
          <label className="psk-confirm">
            <input
              type="checkbox"
              checked={saved}
              disabled={disabled}
              onChange={(event) => setSaved(event.target.checked)}
            />
            I saved the updated profile and am ready to switch.
          </label>
        </>
      )}
    </>
  )
}

function PskInstructions({
  peer,
  confirmRemoval,
  actions,
}: {
  peer: Peer
  confirmRemoval: boolean
  actions: ReturnType<typeof usePskActions>
}) {
  if (confirmRemoval)
    return (
      <div className="notice notice-error">
        {peer.psk_enabled
          ? 'New handshakes will fail until you also remove PresharedKey from the client. Keep a separate management connection open.'
          : 'This invalidates the prepared key and its ID. If another administrator has activated it, this action also disables the active PSK.'}
      </div>
    )
  if (!peer.psk_enabled)
    return <PskSetup actions={actions} address={peer.address} />
  return (
    <div className="notice">
      <ShieldCheck size={18} />
      <span>
        {peer.applied
          ? 'This peer uses a preshared key.'
          : 'PSK activation is unverified. Check the peer before switching profiles.'}{' '}
        The API cannot show the key again. To replace a lost key, disable it
        first, then prepare a new one.
      </span>
    </div>
  )
}

export function PskDialog(props: PskDialogProps) {
  const { server, peer, onBack, onClose } = props
  const [removing, setRemoving] = useState<'disable' | 'discard'>()
  const actions = usePskActions(props)
  const { change, busy, canChange, disabled, saved, preparationId } = actions
  const action = peer.psk_enabled ? 'disable' : 'discard'
  const removal = action === 'disable' ? 'Disable PSK' : 'Discard preparation'
  // Never carry confirmation over if a refresh changes the action.
  const confirmRemoval = removing === action
  const setup = !confirmRemoval && !peer.psk_enabled

  return (
    <Dialog
      title={confirmRemoval ? `${removal}?` : 'Preshared key (PSK)'}
      description={`${peer.address}/32 · ${server.name}`}
      onClose={onClose}
      busy={busy}
      wide={!!actions.prepare.data && setup}
    >
      <div className="dialog-body">
        {!canChange && (
          <ErrorNotice message="Only active peers can change their PSK." />
        )}
        <PskInstructions
          peer={peer}
          confirmRemoval={confirmRemoval}
          actions={actions}
        />
        {change.error && <ErrorNotice message={errorMessage(change.error)} />}
        <div className="dialog-actions">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (!confirmRemoval) return onBack()
              setRemoving(undefined)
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
                setRemoving(action)
              }
            }}
          >
            {change.isPending && confirmRemoval && <Spinner />}
            {removal}
          </Button>
          {setup && preparationId && (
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
