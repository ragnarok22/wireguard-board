import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import type { Peer } from '@/lib/api-types'
import { createdPeer, jsonResponse, live, peer, vpnStats } from './api-fixtures'
import { proxyPath } from './proxy-fixtures'
import { renderDashboard } from './render-dashboard'

const path = `/v1/peers/${peer.id}`
const device = {
  ...peer,
  name: 'Office laptop',
  external_id: 'Asset-42',
  description: 'Shared device',
}
const suspended: Peer = { ...device, state: 'suspended', observation: null }
const currentVersion = () => jsonResponse({ ...live, version: '0.11.1' })
const button = (name: string) => screen.getByRole('button', { name })
const inventory = (item: Peer) =>
  jsonResponse({ items: [item], next_cursor: null })

async function openPeer() {
  const user = userEvent.setup()
  await user.click(
    await screen.findByRole('button', { name: `View peer ${peer.address}/32` }),
  )
  await waitFor(() => expect(button('Edit peer')).toBeEnabled())
  return user
}

describe('wireguard-api 0.11.1 management', () => {
  it('keeps 0.11.0 usage and PSK support without new controls or request fields', async () => {
    const user = userEvent.setup()
    const { mock } = renderDashboard({
      '/livez': () => jsonResponse({ ...live, version: '0.11.0' }),
      '/v1/peers': ({ method }) =>
        method ? jsonResponse(createdPeer, 201) : inventory(peer),
    })
    await user.click(
      await screen.findByRole('button', {
        name: `View peer ${peer.address}/32`,
      }),
    )
    await screen.findByText('12 GiB')
    expect(button('Manage PSK')).toBeEnabled()
    expect(
      screen.queryByRole('button', { name: /Edit peer|Suspend peer/ }),
    ).toBeNull()
    await user.click(button('Done'))
    expect(screen.queryByRole('button', { name: 'Filter peers' })).toBeNull()
    await user.click(button('Add peer'))
    expect(screen.queryByLabelText('Peer name')).toBeNull()
    await user.click(button('Create peer'))
    await screen.findByText('Your peer is ready')
    expect(mock.mock.calls.find(([, init]) => init?.method)?.[1]?.body).toBe(
      '{"key_mode":"generated"}',
    )
  })

  it('trims metadata, validates lengths and retries creation with the same fields and key', async () => {
    let first = true
    const { mock } = renderDashboard({
      '/livez': currentVersion,
      '/v1/peers': ({ method }) => {
        if (!method) return inventory(peer)
        if (first) {
          first = false
          return jsonResponse({}, 503)
        }
        return jsonResponse({ ...createdPeer, peer: device }, 201)
      },
    })
    const user = userEvent.setup()
    await screen.findByRole('button', { name: 'Filter peers' })
    await user.click(button('Add peer'))
    const input = screen.getByLabelText('Peer name')
    fireEvent.change(input, { target: { value: 'x'.repeat(129) } })
    await user.click(button('Create peer'))
    expect(screen.getByRole('alert')).toHaveTextContent('128 characters')
    fireEvent.change(input, { target: { value: `  ${device.name}  ` } })
    await user.click(screen.getByText('Advanced options'))
    await user.type(screen.getByLabelText('External ID'), device.external_id)
    await user.type(screen.getByLabelText('Description'), device.description)
    await user.click(button('Create peer'))
    await user.click(
      await screen.findByRole('button', { name: 'Retry same request' }),
    )
    await screen.findByText('Your peer is ready')
    const writes = mock.mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(writes).toHaveLength(2)
    const [, firstRequest] = writes[0]
    const [, secondRequest] = writes[1]
    expect(JSON.parse(String(firstRequest?.body))).toEqual({
      key_mode: 'generated',
      name: device.name,
      external_id: device.external_id,
      description: device.description,
    })
    expect(secondRequest?.body).toBe(firstRequest?.body)
    expect(new Headers(firstRequest?.headers).get('Idempotency-Key')).toBe(
      new Headers(secondRequest?.headers).get('Idempotency-Key'),
    )
  })

  it('edits only changed fields, clears with null and refreshes the searchable list', async () => {
    let current: Peer = device
    const { mock } = renderDashboard({
      '/livez': currentVersion,
      '/v1/peers': () => inventory(current),
      [path]: ({ method, body }) => {
        if (method === 'PATCH')
          current = { ...current, ...JSON.parse(String(body)) }
        return jsonResponse(current)
      },
    })
    const user = await openPeer()
    await user.click(button('Edit peer'))
    await user.click(button('Save changes'))
    expect(mock.mock.calls.some(([, init]) => init?.method)).toBe(false)
    await user.click(button('Edit peer'))
    await user.clear(screen.getByLabelText('Description'))
    await user.clear(screen.getByLabelText('Peer name'))
    await user.type(screen.getByLabelText('Peer name'), '  Travel laptop ')
    await user.click(button('Save changes'))
    await within(screen.getByRole('dialog')).findByText('Travel laptop')
    const writes = mock.mock.calls.filter(([, init]) => init?.method)
    expect(writes).toHaveLength(1)
    expect(writes[0][1]?.method).toBe('PATCH')
    expect(JSON.parse(String(writes[0][1]?.body))).toEqual({
      name: 'Travel laptop',
      description: null,
    })
    await user.click(button('Done'))
    await user.type(screen.getByRole('searchbox'), 'asset-42')
    expect(button('Travel laptop')).toBeInTheDocument()
    expect(localStorage.length).toBe(0)
  })

  it('combines state and server filters and clears a filtered empty list', async () => {
    const { mock } = renderDashboard({
      '/livez': currentVersion,
      '/v1/peers': (_, url) =>
        url.searchParams.has('psk_enabled')
          ? jsonResponse({ items: [], next_cursor: null })
          : inventory(suspended),
    })
    const user = userEvent.setup()
    await screen.findByRole('button', { name: 'Filter peers' })
    await user.selectOptions(
      screen.getByLabelText('Filter peers by activity'),
      'suspended',
    )
    await user.click(button('Filter peers'))
    await user.type(screen.getByLabelText('Name contains'), 'office')
    await user.type(screen.getByLabelText('External ID'), device.external_id)
    await user.type(screen.getByLabelText('VPN address'), '10.0')
    await user.selectOptions(screen.getByLabelText('Preshared key'), 'false')
    await user.click(button('Apply filters'))
    expect(screen.getByRole('alert')).toHaveTextContent('IPv4')
    await user.clear(screen.getByLabelText('VPN address'))
    await user.type(screen.getByLabelText('VPN address'), peer.address)
    await user.click(button('Apply filters'))
    await screen.findByText('No matching peers')
    const [input, options] = mock.mock.calls.find(([url]) =>
      proxyPath(url).includes('psk_enabled'),
    )!
    const query = new URL(proxyPath(input), 'https://board.example.com')
      .searchParams
    expect(Object.fromEntries(query)).toEqual({
      limit: '100',
      state: 'suspended',
      address: peer.address,
      psk_enabled: 'false',
    })
    expect(new Headers(options?.headers).get('X-WireGuard-Peer-Filters')).toBe(
      'name=office&external_id=Asset-42',
    )
    await user.click(button('Clear filters'))
    await screen.findByRole('button', { name: device.name })
  })

  it('confirms a suspension, tracks 202 after closing and resumes the same peer without credentials', async () => {
    let current: Peer = device
    const { mock } = renderDashboard({
      '/livez': currentVersion,
      '/v1/peers': () => inventory(current),
      [path]: () => jsonResponse(current),
      [`${path}/suspend`]: () => {
        current = { ...device, state: 'suspending', applied: false }
        return jsonResponse(current, 202, { 'Retry-After': '7' })
      },
      [`${path}/resume`]: () => {
        current = device
        return jsonResponse(current)
      },
    })
    const user = await openPeer()
    await user.click(button('Suspend peer'))
    expect(mock.mock.calls.some(([, init]) => init?.method)).toBe(false)
    await user.click(button('Suspend peer'))
    await screen.findByText(/Suspension unverified/)
    expect(screen.queryByRole('button', { name: 'Resume peer' })).toBeNull()
    await user.click(button('Done'))
    await screen.findByText(/Suspension pending/)
    current = device
    await user.click(button('Check peer'))
    expect(screen.getByText(/Suspension pending/)).toBeInTheDocument()
    current = suspended
    await user.click(button('Check peer'))
    await waitFor(() =>
      expect(screen.queryByText(/Suspension pending/)).toBeNull(),
    )
    await user.click(button(device.name))
    await screen.findByText(/confirmed the key is absent/)
    expect(screen.getByText('Absent')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Manage PSK' })).toBeNull()
    await user.click(button('Resume peer'))
    await user.click(button('Resume peer'))
    await screen.findByText('Installed')
    expect(button('Manage PSK')).toBeEnabled()
    const writes = mock.mock.calls.filter(([, init]) => init?.method)
    expect(writes.map(([url]) => proxyPath(url))).toEqual([
      `${path}/suspend`,
      `${path}/resume`,
    ])
    for (const [, init] of writes) {
      expect(init?.method).toBe('POST')
      expect(init?.body).toBeUndefined()
      expect(new Headers(init?.headers).has('Idempotency-Key')).toBe(false)
    }
  })

  it('flags a suspended key still present in WireGuard despite recent traffic', async () => {
    const drift = {
      ...suspended,
      observation: peer.observation,
      applied: false,
    }
    renderDashboard({
      '/livez': currentVersion,
      '/v1/peers': () => inventory(drift),
      [path]: () => jsonResponse(drift),
      '/v1/stats': () =>
        jsonResponse({
          ...vpnStats,
          peers: {
            ...vpnStats.peers,
            suspending: 2,
            suspended: 3,
            resuming: 4,
            suspended_present: 1,
          },
        }),
    })
    await screen.findByText('Key still present')
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Suspended keys still present in WireGuard: 1',
    )
    expect(screen.getByText('2 / 3 / 4')).toBeInTheDocument()
    await openPeer()
    expect(
      within(screen.getByRole('dialog')).getByRole('alert'),
    ).toHaveTextContent('Traffic may still pass')
    expect(screen.queryByText('Absent')).toBeNull()
    expect(button('Suspend peer')).toBeEnabled()
  })
})
