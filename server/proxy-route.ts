import { z } from 'zod'
import { peerFiltersSchema } from '../shared/peer-fields.ts'
import { ProxyError } from './proxy-error.ts'

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const peer = new RegExp(`^/v1/peers/${uuid}$`, 'i')
const template = new RegExp(`^/v1/peers/${uuid}/config-template$`, 'i')
const peerStats = new RegExp(`^/v1/peers/${uuid}/stats$`, 'i')
const access = new RegExp(`^/v1/peers/${uuid}/(suspend|resume)$`, 'i')
const preparePsk = new RegExp(`^/v1/peers/${uuid}/psk/prepare$`, 'i')
const psk = new RegExp(`^/v1/peers/${uuid}/psk$`, 'i')
const operation = new RegExp(`^/v1/operations/${uuid}$`, 'i')
export const uuidValue = new RegExp(`^${uuid}$`, 'i')
export type RequestBody = 'create' | 'activate' | 'metadata' | 'none'

const peerQuery = peerFiltersSchema.extend({
  limit: z
    .string()
    .regex(/^\d+$/)
    .refine((value) => Number(value) >= 1 && Number(value) <= 100)
    .optional(),
  after: z.string().regex(uuidValue).optional(),
})

export function validateRoute(
  path: string | null,
  method: string,
  filters?: string | null,
) {
  const activation = method === 'PUT' && !!path && psk.test(path)
  const patch = method === 'PATCH' && !!path && peer.test(path)
  if (!activation && !patch && !['GET', 'POST', 'DELETE'].includes(method))
    throw new ProxyError(
      405,
      'proxy_method_not_allowed',
      'This method is not supported for this WireGuard route.',
    )
  const invalid = () =>
    new ProxyError(
      400,
      'proxy_invalid_route',
      'This route or its query parameters are not supported by the WireGuard proxy.',
    )
  if (
    !path ||
    path.length > 2048 ||
    !path.startsWith('/') ||
    /[\\#\s]/.test(path)
  )
    throw invalid()
  const [pathname, query = '', ...extra] = path.split('?')
  if (extra.length || (method !== 'GET' && path !== pathname)) throw invalid()
  const listing = method === 'GET' && pathname === '/v1/peers'
  if (!listing && (path.includes('%') || filters)) throw invalid()
  const params = new URLSearchParams(query)
  if (filters) {
    if (filters.length > 4096) throw invalid()
    for (const [key, value] of new URLSearchParams(filters)) {
      if (key !== 'name' && key !== 'external_id') throw invalid()
      params.append(key, value)
    }
  }
  const names = [...params.keys()]
  if (new Set(names).size !== names.length) throw invalid()
  const publicRead = ['/livez', '/readyz', '/metrics'].includes(pathname)
  const fixedRead =
    publicRead || ['/v1/server', '/v1/system', '/v1/stats'].includes(pathname)
  const creation = method === 'POST' && pathname === '/v1/peers'
  const allowed =
    (method === 'GET' &&
      (fixedRead ||
        listing ||
        peer.test(pathname) ||
        template.test(pathname) ||
        peerStats.test(pathname) ||
        operation.test(pathname))) ||
    creation ||
    (method === 'POST' &&
      (preparePsk.test(pathname) || access.test(pathname))) ||
    patch ||
    activation ||
    (method === 'DELETE' && (peer.test(pathname) || psk.test(pathname)))
  if (!allowed) throw invalid()
  if (listing) {
    if (!peerQuery.safeParse(Object.fromEntries(params)).success)
      throw invalid()
    // Encode each validated value exactly once, including literal %, & and #.
    path = params.size ? `${pathname}?${params}` : pathname
  } else {
    for (const [name, value] of params) {
      const valid =
        ((pathname === '/v1/stats' && name === 'handshake_window_seconds') ||
          (peerStats.test(pathname) && name === 'activity_window_seconds')) &&
        /^\d+$/.test(value) &&
        Number(value) >= 1 &&
        Number(value) <= 3600
      if (!valid) throw invalid()
    }
  }
  const body: RequestBody = creation
    ? 'create'
    : activation
      ? 'activate'
      : patch
        ? 'metadata'
        : 'none'
  return {
    path,
    authenticated: !publicRead,
    metrics: pathname === '/metrics',
    body,
  }
}
