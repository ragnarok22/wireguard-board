import { z } from 'zod'

export const peerStateSchema = z.enum([
  'pending',
  'active',
  'suspending',
  'suspended',
  'resuming',
  'deleting',
])

// The API measures Unicode code points after stripping surrounding whitespace.
function text(limit: number) {
  return z
    .string()
    .trim()
    .min(1)
    .refine((value) => !value.includes('\0') && [...value].length <= limit)
}

const shortText = text(128)
export const peerMetadataSchema = z.strictObject({
  name: shortText.nullish(),
  description: text(1024).nullish(),
  external_id: shortText.nullish(),
})
export type PeerMetadata = z.infer<typeof peerMetadataSchema>
export const peerPatchSchema = peerMetadataSchema.refine(
  (value) => Object.keys(value).length > 0,
)

export const metadataError =
  'Use up to 128 characters for the name and external ID, and 1,024 for the description. Remove any null characters.'

export function metadataChanges(fields: FormData, initial?: PeerMetadata) {
  const changes: PeerMetadata = {}
  for (const key of ['name', 'external_id', 'description'] as const) {
    const field = fields.get(key)
    if (typeof field !== 'string') continue
    // Browser controls normalize line endings. Leave untouched API values alone.
    const previous = initial?.[key] ?? ''
    const displayed =
      key === 'description'
        ? previous.replace(/\r\n?/g, '\n')
        : previous.replace(/[\r\n]/g, '')
    if (field.trim() !== displayed.trim()) changes[key] = field.trim() || null
  }
  return peerMetadataSchema.safeParse(changes)
}

export const peerFiltersSchema = z.strictObject({
  name: shortText.optional(),
  external_id: shortText.optional(),
  address: z.ipv4().optional(),
  state: peerStateSchema.optional(),
  psk_enabled: z.enum(['true', 'false']).optional(),
})
export type PeerFilters = z.infer<typeof peerFiltersSchema>
