import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { vi } from 'vitest'
import { ServerDashboard } from '@/features/dashboard/server-dashboard'
import { proxyPath } from './proxy-fixtures'
import {
  health,
  jsonResponse,
  live,
  peer,
  peerStats,
  server,
  serverInfo,
  systemInfo,
  vpnStats,
} from './api-fixtures'

const reads: Record<string, unknown> = {
  '/livez': live,
  '/readyz': health,
  '/v1/system': systemInfo,
  '/v1/stats': vpnStats,
  '/v1/server': serverInfo,
  '/v1/peers': { items: [peer], next_cursor: null },
  [`/v1/peers/${peer.id}`]: peer,
  [`/v1/peers/${peer.id}/stats`]: peerStats,
}

export function renderDashboard(
  overrides: Record<string, (options: RequestInit, url: URL) => Response> = {},
) {
  const mock = vi.fn(async (input: string, options: RequestInit = {}) => {
    const url = new URL(proxyPath(input), 'http://localhost')
    if (overrides[url.pathname]) return overrides[url.pathname](options, url)
    if (options.method || !(url.pathname in reads))
      throw new Error('Unexpected API request')
    return jsonResponse(reads[url.pathname])
  })
  vi.stubGlobal('fetch', mock)
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  client.setQueryData(['releases'], {
    api: { status: 'none' },
    board: { status: 'none' },
  })
  render(
    <QueryClientProvider client={client}>
      <ServerDashboard
        server={server}
        onSettings={vi.fn()}
        onLock={vi.fn()}
        onNotice={vi.fn()}
      />
    </QueryClientProvider>,
  )
  return { mock, client }
}
