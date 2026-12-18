import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { ErrorNotice, Spinner } from '@/components/ui/feedback'
import { updateCachedPeer } from '@/hooks/use-operations'
import { api, errorMessage } from '@/lib/api-client'
import type { Peer, ServerConnection } from '@/lib/api-types'
import {
  metadataChanges,
  metadataError,
  type PeerMetadata,
} from '../../../shared/peer-fields'

export function PeerProfile({
  peer,
  loaded,
  onEdit,
}: {
  peer: Peer
  loaded: boolean
  onEdit: () => void
}) {
  return (
    <div className="peer-profile">
      <dl className="detail-grid">
        <div>
          <dt>Peer name</dt>
          <dd>{peer.name ?? '—'}</dd>
        </div>
        <div>
          <dt>External ID</dt>
          <dd className="mono">{peer.external_id ?? '—'}</dd>
        </div>
        {peer.description && (
          <div className="peer-description">
            <dt>Description</dt>
            <dd>{peer.description}</dd>
          </div>
        )}
      </dl>
      {peer.state !== 'deleting' && (
        <Button variant="outline" disabled={!loaded} onClick={onEdit}>
          <Pencil /> Edit peer
        </Button>
      )}
    </div>
  )
}

export function PeerNameField({ initial }: { initial?: PeerMetadata }) {
  return (
    <label className="field">
      Peer name
      <input
        name="name"
        autoComplete="off"
        defaultValue={initial?.name ?? ''}
        placeholder="Office laptop (optional)"
      />
    </label>
  )
}

export function PeerNotesFields({ initial }: { initial?: PeerMetadata }) {
  return (
    <>
      <label className="field">
        External ID
        <input
          name="external_id"
          autoComplete="off"
          defaultValue={initial?.external_id ?? ''}
          placeholder="Unique on this server (optional)"
        />
      </label>
      <label className="field">
        Description
        <textarea
          name="description"
          rows={3}
          defaultValue={initial?.description ?? ''}
          placeholder="Optional notes visible to other administrators"
        />
      </label>
    </>
  )
}

export function EditPeerDialog({
  peer,
  server,
  onClose,
  onBack,
}: {
  peer: Peer
  server: ServerConnection
  onClose: () => void
  onBack: () => void
}) {
  // Compare against the values displayed when editing began, even after a refresh.
  const [initial] = useState(peer)
  const [validation, setValidation] = useState('')
  const client = useQueryClient()
  const edit = useMutation({
    mutationFn: (changes: PeerMetadata) =>
      api.updatePeer(server, peer.id, changes),
    retry: false,
    gcTime: 0,
    onSuccess: async (updated) => {
      await updateCachedPeer(client, server, updated)
      onBack()
    },
  })
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const result = metadataChanges(new FormData(event.currentTarget), initial)
    if (!result.success) return setValidation(metadataError)
    if (!Object.keys(result.data).length) return onBack()
    setValidation('')
    edit.mutate(result.data)
  }
  return (
    <Dialog
      title="Edit peer"
      description={`${peer.address}/32 · ${server.name}`}
      busy={edit.isPending}
      onClose={onClose}
    >
      <form className="dialog-body" onSubmit={submit}>
        <fieldset disabled={edit.isPending}>
          <PeerNameField initial={initial} />
          <PeerNotesFields initial={initial} />
          <p className="field-hint">
            Empty a field to clear it. Changes leave VPN access unchanged.
          </p>
        </fieldset>
        {validation && <ErrorNotice message={validation} />}
        {edit.error && <ErrorNotice message={errorMessage(edit.error)} />}
        <div className="dialog-actions">
          <Button variant="outline" disabled={edit.isPending} onClick={onBack}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={edit.isPending || peer.state === 'deleting'}
          >
            {edit.isPending && <Spinner />} Save changes
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
