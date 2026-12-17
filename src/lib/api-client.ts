import type { z } from 'zod'
import { matchesPskChange, retryDelay } from './api-protocol'
import {
  configTemplateSchema,
  createdPeerSchema,
  livenessSchema,
  operationSchema,
  peerSchema,
  peerStatsSchema,
  peersSchema,
  pskPeerSchema,
  pskPreparationSchema,
  readinessSchema,
  serverInfoSchema,
  systemInfoSchema,
  vpnStatsSchema,
  type Peer,
  type PeerInput,
  type PskChange,
  type ServerConnection,
} from './api-types'

export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  constructor(message: string, status = 0, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

const conflictAdvice = new Map([
  [
    'address_pool_exhausted',
    'The address pool is full. Revoke an unused peer and wait for removal before creating another.',
  ],
  [
    'address_already_reserved',
    'This address is reserved. Choose another address or leave it blank for automatic allocation.',
  ],
  [
    'public_key_already_exists',
    'This public key is already in use. Check the existing peer or use a different key.',
  ],
  [
    'idempotency_key_mismatch',
    'This request key already belongs to a different request. Check the original peer before starting a new request.',
  ],
  [
    'idempotency_peer_revoked',
    'The original peer is being deleted or has been revoked. Wait for removal, then create a replacement with a new request key.',
  ],
  [
    'peer_not_active',
    'Only active peers can change their preshared key. Check the peer state.',
  ],
  [
    'psk_already_prepared',
    'A PSK is already prepared. Use its saved preparation ID to activate it, or discard it and prepare a new one.',
  ],
  [
    'psk_already_enabled',
    'This peer already has a PSK. Keep the current profile or disable its PSK before preparing another.',
  ],
  [
    'psk_change_pending',
    'A PSK change is pending. Wait for WireGuard to apply it before preparing another key.',
  ],
  [
    'psk_preparation_mismatch',
    'This preparation ID does not match the peer. Check the saved ID and selected peer.',
  ],
])

async function request<T>(
  server: ServerConnection,
  path: string,
  schema: z.ZodType<T> | 'text',
  options: RequestInit = {},
  publicRequest = false,
  acceptNotReady = false,
): Promise<{ data: T | null; retryAfterMs: number; status: number }> {
  const timeout = AbortSignal.timeout(12_000)
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout
  try {
    const headers = new Headers(options.headers)
    headers.set('X-WireGuard-Server', server.url)
    headers.set('Accept', schema === 'text' ? 'text/plain' : 'application/json')
    if (!publicRequest) headers.set('X-API-Token', server.token ?? '')
    if (options.body) headers.set('Content-Type', 'application/json')
    const response = await fetch(
      `/api/wireguard?path=${encodeURIComponent(path)}`,
      {
        ...options,
        signal,
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        headers,
      },
    )
    if (!response.ok && !(acceptNotReady && response.status === 503)) {
      const body: unknown = await response.json().catch(() => null)
      let message = `The API returned HTTP ${response.status}.`
      let code: string | undefined
      if (body && typeof body === 'object') {
        if ('code' in body && typeof body.code === 'string') code = body.code
        if ('detail' in body && typeof body.detail === 'string')
          message = body.detail
      }
      if (response.status === 401 || response.status === 403)
        message = 'Authentication failed. Check this server’s API token.'
      else if (response.status === 409 && code)
        message = conflictAdvice.get(code) ?? message
      else if (
        response.status === 429 &&
        !(
          body &&
          typeof body === 'object' &&
          'detail' in body &&
          typeof body.detail === 'string'
        )
      )
        message = 'Too many requests. Wait one minute before trying again.'
      throw new ApiError(message, response.status, code)
    }
    const meta = { status: response.status, retryAfterMs: retryDelay(response) }
    if (response.status === 204) return { data: null, ...meta }
    if (schema === 'text')
      return { data: (await response.text()) as T, ...meta }
    const body: unknown = await response.json()
    const parsed = schema.safeParse(body)
    if (!parsed.success)
      throw new ApiError(
        'The API returned an unexpected response. Check the backend version.',
        response.status,
      )
    return { data: parsed.data, ...meta }
  } catch (error) {
    if (error instanceof ApiError || options.signal?.aborted) throw error
    if (timeout.aborted)
      throw new ApiError(
        'The server took too long to respond. Try refreshing its status.',
      )
    throw new ApiError(
      'Could not reach the board’s proxy. Check your network and the board deployment.',
    )
  }
}

async function requiredRequest<T>(
  server: ServerConnection,
  path: string,
  schema: z.ZodType<T>,
  options: RequestInit,
  publicRequest = false,
  acceptNotReady = false,
) {
  const result = await request(
    server,
    path,
    schema,
    options,
    publicRequest,
    acceptNotReady,
  )
  if (result.data === null)
    throw new ApiError('The API returned an unexpected empty response.')
  return { ...result, data: result.data }
}

async function read<T>(
  server: ServerConnection,
  path: string,
  schema: z.ZodType<T>,
  signal?: AbortSignal,
  publicRequest = false,
  acceptNotReady = false,
): Promise<T> {
  return (
    await requiredRequest(
      server,
      path,
      schema,
      { signal },
      publicRequest,
      acceptNotReady,
    )
  ).data
}
const peerPath = (id: string) => `/v1/peers/${encodeURIComponent(id)}`

async function changePsk(
  server: ServerConnection,
  id: string,
  preparationId: string | null,
): Promise<PskChange> {
  const enable = preparationId !== null
  const {
    data: peer,
    status,
    retryAfterMs,
  } = await requiredRequest(
    server,
    `${peerPath(id)}/psk`,
    pskPeerSchema,
    enable
      ? {
          method: 'PUT',
          body: JSON.stringify({ preparation_id: preparationId }),
        }
      : { method: 'DELETE' },
  )
  if (
    !matchesPskChange(peer, id, enable) ||
    (status !== 200 && status !== 202) ||
    peer.applied !== (status === 200)
  )
    throw new ApiError(
      'Unexpected PSK response. Refresh the peer to verify the change.',
      status,
    )
  return { peer, retryAfterMs }
}

export const api = {
  live: (server: ServerConnection, signal?: AbortSignal) =>
    read(server, '/livez', livenessSchema, signal, true),
  ready: (server: ServerConnection, signal?: AbortSignal) =>
    read(server, '/readyz', readinessSchema, signal, true, true),
  server: (server: ServerConnection, signal?: AbortSignal) =>
    read(server, '/v1/server', serverInfoSchema, signal),
  system: (server: ServerConnection, signal?: AbortSignal) =>
    read(server, '/v1/system', systemInfoSchema, signal),
  stats: (
    server: ServerConnection,
    signal?: AbortSignal,
    handshakeWindowSeconds?: number,
  ) =>
    read(
      server,
      `/v1/stats${handshakeWindowSeconds === undefined ? '' : `?handshake_window_seconds=${encodeURIComponent(handshakeWindowSeconds)}`}`,
      vpnStatsSchema,
      signal,
    ),
  peerPage: (server: ServerConnection, after?: string, signal?: AbortSignal) =>
    read(
      server,
      `/v1/peers?limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`,
      peersSchema,
      signal,
    ),
  async peers(server: ServerConnection, signal?: AbortSignal): Promise<Peer[]> {
    const peers = new Map<string, Peer>()
    const cursors = new Set<string>()
    let after: string | undefined
    do {
      const page = await api.peerPage(server, after, signal)
      page.items.forEach((peer) => peers.set(peer.id, peer))
      after = page.next_cursor ?? undefined
      if (after && cursors.has(after))
        throw new ApiError('The API returned a repeated pagination cursor.')
      if (after) cursors.add(after)
    } while (after)
    return [...peers.values()]
  },
  async peer(server: ServerConnection, id: string, signal?: AbortSignal) {
    const peer = await read(server, peerPath(id), peerSchema, signal)
    if (peer.id !== id)
      throw new ApiError(
        'The API returned a different peer. Refresh the inventory.',
      )
    return peer
  },
  peerStats: (
    server: ServerConnection,
    id: string,
    signal?: AbortSignal,
    activityWindowSeconds?: number,
  ) =>
    read(
      server,
      `${peerPath(id)}/stats${activityWindowSeconds === undefined ? '' : `?activity_window_seconds=${encodeURIComponent(activityWindowSeconds)}`}`,
      peerStatsSchema,
      signal,
    ),
  async preparePsk(server: ServerConnection, id: string) {
    return (
      await requiredRequest(
        server,
        `${peerPath(id)}/psk/prepare`,
        pskPreparationSchema,
        { method: 'POST' },
      )
    ).data
  },
  activatePsk: (server: ServerConnection, id: string, preparationId: string) =>
    changePsk(server, id, preparationId),
  disablePsk: (server: ServerConnection, id: string) =>
    changePsk(server, id, null),
  async createPeer(
    server: ServerConnection,
    input: PeerInput,
    requestKey: string,
  ) {
    const result = await requiredRequest(
      server,
      '/v1/peers',
      createdPeerSchema,
      {
        method: 'POST',
        body: JSON.stringify(input),
        headers: { 'Idempotency-Key': requestKey },
      },
    )
    return { ...result.data, retryAfterMs: result.retryAfterMs }
  },
  peerConfig: (server: ServerConnection, id: string, signal?: AbortSignal) =>
    read(
      server,
      `${peerPath(id)}/config-template`,
      configTemplateSchema,
      signal,
    ),
  async deletePeer(server: ServerConnection, id: string) {
    const result = await request(server, peerPath(id), operationSchema, {
      method: 'DELETE',
    })
    return result.data
      ? { operation: result.data, retryAfterMs: result.retryAfterMs }
      : null
  },
  async operation(server: ServerConnection, id: string, signal?: AbortSignal) {
    const result = await requiredRequest(
      server,
      `/v1/operations/${encodeURIComponent(id)}`,
      operationSchema,
      { signal },
    )
    return { operation: result.data, retryAfterMs: result.retryAfterMs }
  },
  async metrics(server: ServerConnection, signal?: AbortSignal) {
    const result = await request<string>(
      server,
      '/metrics',
      'text',
      { signal },
      true,
    )
    if (result.data === null)
      throw new ApiError('The API returned an unexpected empty response.')
    return result.data
  },
  async testConnection(server: ServerConnection, signal?: AbortSignal) {
    const [live] = await Promise.all([
      api.live(server, signal),
      api.ready(server, signal),
      api.peerPage(server, undefined, signal),
      api.server(server, signal),
    ])
    return live
  },
}

export const serverQueryKey = (server: ServerConnection) =>
  ['server', server.id, server.session] as const
export const errorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : 'Something went wrong. Please try again.'
