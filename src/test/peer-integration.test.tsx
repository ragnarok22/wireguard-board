import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { peerQueryKey } from '@/hooks/use-operations'
import {
  jsonResponse,
  live,
  peer,
  peerStats,
  preparation,
  presharedKey,
  server,
} from './api-fixtures'
import { proxyPath } from './proxy-fixtures'
import { renderDashboard } from './render-dashboard'

const path = `/v1/peers/${peer.id}`
const psk = `${path}/psk`
const button = (name: string) => screen.getByRole('button', { name })

async function openPeer() {
  const user = userEvent.setup()
  await user.click(
    await screen.findByRole('button', { name: `View peer ${peer.address}/32` }),
  )
  return user
}

async function openPsk() {
  const user = await openPeer()
  await waitFor(() => expect(button('Manage PSK')).toBeEnabled())
  await user.click(button('Manage PSK'))
  return user
}

describe('per-peer telemetry', () => {
  it('requests one persistent sample on inspection and keeps it separate from interface activity', async () => {
    const { mock } = renderDashboard({
      [`${path}/stats`]: (_, url) =>
        jsonResponse(
          url.searchParams.get('activity_window_seconds') === '60'
            ? {
                ...peerStats,
                recently_active: false,
                last_seen_at: null,
                last_handshake_at: null,
                rx_bytes_total: 2 ** 64,
              }
            : peerStats,
        ),
    })
    await screen.findByText('PSK off')
    const calls = () =>
      mock.mock.calls.filter(([url]) =>
        proxyPath(url).startsWith(`${path}/stats`),
      )
    expect(calls()).toHaveLength(0)
    const user = await openPeer()
    const region = within(
      screen.getByRole('region', { name: 'Persistent peer traffic' }),
    )
    await region.findByText('12 GiB')
    expect(region.getByText('50 GiB')).toBeInTheDocument()
    expect(region.getByText('0 B/s')).toBeInTheDocument()
    expect(region.getByText('—')).toBeInTheDocument()
    expect(region.getByText('Recently active')).toBeInTheDocument()
    expect(new Headers(calls()[0][1]?.headers).get('X-API-Token')).toBe(
      server.token,
    )
    await user.selectOptions(region.getByRole('combobox'), '60')
    await region.findByText('No recent activity')
    expect(region.getAllByText('Unknown')).toHaveLength(2)
    expect(region.getByText('16 EiB')).toBeInTheDocument()
    expect(calls().map(([url]) => proxyPath(url))).toEqual([
      `${path}/stats?activity_window_seconds=180`,
      `${path}/stats?activity_window_seconds=60`,
    ])
    await user.click(button('Done'))
    expect(screen.queryByText('16 EiB')).not.toBeInTheDocument()
  })
  it('hides stale totals on sampling failure and recovers independently', async () => {
    let fail = false
    renderDashboard({
      [`${path}/stats`]: () =>
        fail
          ? jsonResponse(
              { code: 'telemetry_unavailable', detail: 'Waiting for a sample' },
              503,
            )
          : jsonResponse(peerStats),
    })
    const user = await openPeer()
    await screen.findByText('12 GiB')
    fail = true
    await user.click(button('Refresh peer traffic'))
    await screen.findByText(/Waiting for a sample/)
    expect(screen.queryByText('12 GiB')).not.toBeInTheDocument()
    expect(button('Manage PSK')).toBeEnabled()
    fail = false
    await user.click(button('Retry peer statistics'))
    await screen.findByText('12 GiB')
  })
  it.each(['0.9.0', '0.10.0', '1.0.0-rc.1'])(
    'keeps %s nodes usable without polling unsupported endpoints',
    async (version) => {
      const legacy = {
        ...peer,
        psk_enabled: version === '0.10.0' ? false : undefined,
      }
      const { mock } = renderDashboard({
        '/livez': () => jsonResponse({ ...live, version }),
        '/v1/peers': () => jsonResponse({ items: [legacy], next_cursor: null }),
        [path]: () => jsonResponse(legacy),
      })
      const user = await openPeer()
      await screen.findByText('Peer ID')
      expect(!!screen.queryByRole('button', { name: 'Manage PSK' })).toBe(
        version === '0.10.0',
      )
      expect(
        mock.mock.calls.some(([url]) =>
          proxyPath(url).startsWith(`${path}/stats`),
        ),
      ).toBe(false)
      await user.click(button('Done'))
      await user.click(button('Add peer'))
      await user.click(screen.getByText('Advanced options'))
      expect(!!screen.queryByLabelText(/Preshared key/)).toBe(
        version === '0.10.0',
      )
    },
  )
  it('shows network metrics in the on-demand view and preserves unavailable counters', async () => {
    renderDashboard({
      '/metrics': () =>
        new Response(
          'wireguard_interface_mtu_bytes 1420.0\nwireguard_netns_stats_available 0.0\nwireguard_netns_ipv4_forwarded_datagrams_total 3.5e+04\nwireguard_netns_ipv4_fragmentation_failures_total NaN\nwireguard_netns_tcp_retransmitted_segments_total 0.0\n',
        ),
    })
    await userEvent.setup().click(button('Metrics'))
    const summary = within(
      await screen.findByRole('region', { name: 'Network metrics' }),
    )
    expect(summary.getByText('Partial counters')).toBeInTheDocument()
    expect(summary.getByText('1,420')).toBeInTheDocument()
    expect(summary.getByText('35,000')).toBeInTheDocument()
    expect(
      summary.getByText('Fragmentation failures').nextElementSibling,
    ).toHaveTextContent('—')
    expect(
      summary.getByText('Local TCP retransmissions').nextElementSibling,
    ).toHaveTextContent('0')
  })
})

describe('preshared key lifecycle', () => {
  it('requires a fresh confirmation when a prepared key becomes active during discard', async () => {
    let current = peer
    const { mock, client } = renderDashboard({
      [path]: () => jsonResponse(current),
    })
    const user = await openPsk()
    await user.click(button('Discard preparation'))
    await screen.findByText(/This invalidates the prepared key/)
    current = { ...peer, psk_enabled: true }
    await act(async () => {
      await client.refetchQueries({
        queryKey: peerQueryKey(server, peer.id),
        exact: true,
      })
    })
    await user.click(await screen.findByRole('button', { name: 'Disable PSK' }))
    expect(screen.getByText(/New handshakes will fail/)).toBeInTheDocument()
    expect(mock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(
      false,
    )
  })
  it('retains progress on transient errors and stops tracking when another administrator revokes the peer', async () => {
    let status = 200
    const { mock } = renderDashboard({
      [path]: () =>
        status === 200
          ? jsonResponse({ ...peer, psk_enabled: true })
          : jsonResponse({ detail: 'Peer temporarily unavailable' }, status),
      [psk]: () =>
        jsonResponse({ ...peer, applied: false, observation: null }, 202),
    })
    const user = await openPsk()
    await user.click(button('Disable PSK'))
    await user.click(button('Disable PSK'))
    await screen.findByText('Removal pending')
    await user.click(button('Done'))
    status = 503
    await user.click(button('Check peer'))
    await screen.findByText('Peer temporarily unavailable')
    status = 404
    await user.click(button('Check peer'))
    await waitFor(() =>
      expect(screen.queryByText(/PSK removal pending/)).not.toBeInTheDocument(),
    )
    expect(
      mock.mock.calls.filter(([, init]) => init?.method === 'DELETE'),
    ).toHaveLength(1)
  })
  it('prepares once, activates by ID only, refreshes the template and disables without deleting the peer', async () => {
    let current = { ...peer }
    const { client, mock } = renderDashboard({
      [path]: () => jsonResponse(current),
      [`${psk}/prepare`]: () => jsonResponse(preparation),
      [psk]: ({ method }) => {
        current = { ...peer, psk_enabled: method === 'PUT' }
        return jsonResponse(current)
      },
      [`${path}/config-template`]: () =>
        jsonResponse({
          config: preparation.client_config.replace(
            presharedKey,
            '<YOUR_PRESHARED_KEY>',
          ),
        }),
    })
    const user = await openPsk()
    const clipboard = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue()
    const writes = () => mock.mock.calls.filter(([, init]) => init?.method)
    await user.click(button('Prepare PSK'))
    await screen.findByText(preparation.preparation_id)
    expect(writes()).toHaveLength(1)
    expect(writes()[0][1]?.body).toBeUndefined()
    expect(new Headers(writes()[0][1]?.headers).has('Idempotency-Key')).toBe(
      false,
    )
    expect(button('Activate PSK')).toBeDisabled()
    expect(
      screen.queryByTitle('WireGuard client configuration'),
    ).not.toBeInTheDocument()
    await user.click(button('Copy config'))
    expect(clipboard).toHaveBeenCalledWith(preparation.client_config)
    await user.click(screen.getByRole('checkbox'))
    await user.click(button('Activate PSK'))
    await screen.findByText(/PSK enabled\. Switch/)
    expect(writes()[1][1]?.body).toBe(
      JSON.stringify({ preparation_id: preparation.preparation_id }),
    )
    expect(JSON.stringify(writes())).not.toContain(presharedKey)
    await waitFor(() =>
      expect(client.getMutationCache().getAll()).toHaveLength(0),
    )
    expect(
      JSON.stringify(
        client
          .getQueryCache()
          .getAll()
          .map((q) => q.state.data),
      ),
    ).not.toContain(presharedKey)
    expect(localStorage.length).toBe(0)
    await user.click(button('View config template'))
    await screen.findByText(/Replace <YOUR_PRESHARED_KEY>/)
    expect(
      screen.getByText(/MTU = 1340/, { selector: 'pre' }),
    ).toHaveTextContent('<YOUR_PRESHARED_KEY>')
    await user.click(button('Manage PSK'))
    await user.click(button('Disable PSK'))
    expect(writes()).toHaveLength(2)
    await user.click(button('Cancel'))
    await user.click(button('Disable PSK'))
    await user.click(button('Disable PSK'))
    await screen.findByText(/PSK disabled\. Remove/)
    expect(
      writes().map(([url, init]) => [proxyPath(url), init?.method]),
    ).toEqual([
      [`${psk}/prepare`, 'POST'],
      [psk, 'PUT'],
      [psk, 'DELETE'],
    ])
    expect(writes()[2][1]?.body).toBeUndefined()
    expect(button('Delete peer')).toBeEnabled()
  })
  it('handles existing preparations, invalid IDs and explicit discard', async () => {
    const { mock } = renderDashboard({
      [`${psk}/prepare`]: () =>
        jsonResponse({ code: 'psk_already_prepared' }, 409),
      [psk]: ({ method }) =>
        method === 'PUT'
          ? jsonResponse({ code: 'psk_preparation_mismatch' }, 409)
          : jsonResponse(peer),
    })
    const user = await openPsk()
    await user.click(button('Prepare PSK'))
    await screen.findByText(/A PSK is already prepared/)
    const field = screen.getByLabelText(/Already prepared/)
    await user.type(field, 'invalid')
    expect(
      screen.queryByRole('button', { name: 'Activate PSK' }),
    ).not.toBeInTheDocument()
    await user.clear(field)
    await user.type(field, preparation.preparation_id)
    await user.click(screen.getByRole('checkbox'))
    await user.click(button('Activate PSK'))
    await screen.findByText(/does not match the peer/)
    await user.click(button('Discard preparation'))
    await user.click(button('Discard preparation'))
    await screen.findByText(/Preparation discarded/)
    expect(
      mock.mock.calls.filter(([, options]) => options?.method === 'DELETE'),
    ).toHaveLength(1)
  })
  it('checks the peer after 202 even when the dialog closes, without accepting the wrong PSK state', async () => {
    let current = { ...peer }
    const { client, mock } = renderDashboard({
      [path]: () => jsonResponse(current),
      [psk]: () =>
        jsonResponse(
          { ...peer, psk_enabled: true, applied: false, observation: null },
          202,
          { 'Retry-After': '7' },
        ),
    })
    const user = await openPsk()
    await user.type(
      screen.getByLabelText(/Already prepared/),
      preparation.preparation_id,
    )
    await user.click(screen.getByRole('checkbox'))
    await user.click(button('Activate PSK'))
    await screen.findByText('Activation pending')
    expect(button('Manage PSK')).toBeDisabled()
    await user.click(button('Done'))
    await screen.findByText(/PSK activation pending/)
    const refetch = async () =>
      act(async () => {
        await client.refetchQueries({
          queryKey: peerQueryKey(server, peer.id),
          exact: true,
        })
      })
    await refetch()
    expect(screen.getByText(/PSK activation pending/)).toBeInTheDocument()
    current = { ...peer, psk_enabled: true }
    await refetch()
    await waitFor(() =>
      expect(
        screen.queryByText(/PSK activation pending/),
      ).not.toBeInTheDocument(),
    )
    expect(
      mock.mock.calls.filter(([, options]) => options?.method === 'PUT'),
    ).toHaveLength(1)
    expect(
      mock.mock.calls.some(([url]) =>
        proxyPath(url).startsWith('/v1/operations/'),
      ),
    ).toBe(false)
  })
})
