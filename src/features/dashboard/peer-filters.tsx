import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ErrorNotice } from '@/components/ui/feedback'
import {
  peerFiltersSchema,
  type PeerFilters,
} from '../../../shared/peer-fields'

export function PeerFiltersForm({
  filters,
  onApply,
  onClear,
}: {
  filters: PeerFilters
  onApply: (filters: PeerFilters) => void
  onClear: () => void
}) {
  const [error, setError] = useState('')
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const values: Record<string, string> = {}
    form.forEach((value, key) => {
      if (typeof value === 'string' && value.trim()) values[key] = value.trim()
    })
    const result = peerFiltersSchema.safeParse(values)
    if (!result.success) {
      setError(
        result.error.issues[0].path[0] === 'address'
          ? 'Enter one bare IPv4 address, without a CIDR suffix.'
          : 'Use up to 128 characters for each text filter and remove any null characters.',
      )
      return
    }
    onApply({ ...result.data, state: filters.state })
  }
  return (
    <form
      className="peer-filters"
      onSubmit={submit}
      aria-label="Server filters"
    >
      <div className="filter-grid">
        <label className="field">
          Name contains
          <input
            name="name"
            autoComplete="off"
            defaultValue={filters.name}
            placeholder="Any name"
          />
        </label>
        <label className="field">
          External ID
          <input
            name="external_id"
            autoComplete="off"
            defaultValue={filters.external_id}
            placeholder="Exact, case-sensitive"
          />
        </label>
        <label className="field">
          VPN address
          <input
            name="address"
            defaultValue={filters.address}
            placeholder="Exact IPv4"
          />
        </label>
        <label className="field">
          Preshared key
          <select name="psk_enabled" defaultValue={filters.psk_enabled ?? ''}>
            <option value="">Any setting</option>
            <option value="true">Enabled</option>
            <option value="false">Disabled</option>
          </select>
        </label>
      </div>
      {error && <ErrorNotice message={error} />}
      <div className="dialog-actions">
        <Button variant="outline" onClick={onClear}>
          Reset all
        </Button>
        <Button type="submit">Apply filters</Button>
      </div>
    </form>
  )
}
