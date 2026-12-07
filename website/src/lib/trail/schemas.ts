import { z } from 'zod'
import { CARD_SIZES, type ExternalEntry } from './entry'

/*
 * Guards for external entries: checked when the trail reads them, and later by the sync adapters
 * before they write. Everything a card renders comes through here as plain data.
 */

const LIMITS = {
  name: 120,
  short: 200,
  text: 5000,
  url: 2048,
  mediaPath: 512,
  dataUri: 16_384,
  count: 1_000_000_000_000,
} as const

/** The words typed for a photo in the inbox; the same limits the photo schema applies. */
export const CAPTION_LIMITS = { title: LIMITS.short, place: LIMITS.short, alt: LIMITS.short * 5 }

/** A BCP 47 language tag, as entries carry it. */
export const LANG_TAG = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/

const httpsUrl = z.url({ protocol: /^https$/, hostname: z.regexes.domain }).max(LIMITS.url)
const shortText = z.string().max(LIMITS.short)
const name = z.string().trim().min(1).max(LIMITS.name)
const count = z.number().int().min(0).max(LIMITS.count)
const isoTime = z.iso.datetime({ offset: true })

const MEDIA_PATH = /^\/media\/(?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*\/)*[A-Za-z0-9_~-][A-Za-z0-9._~-]*$/
const DATA_IMAGE = /^data:image\/(?:png|jpeg|webp|gif|avif|svg\+xml)[;,]/
const AVATAR_URL = /^https:\/\/secure\.gravatar\.com\/avatar\/[A-Za-z0-9]+(?:\?[A-Za-z0-9=&]*)?$/

const isMediaPath = (value: string) => value.length <= LIMITS.mediaPath && MEDIA_PATH.test(value)
const isDataImage = (value: string) => value.length <= LIMITS.dataUri && DATA_IMAGE.test(value)

/** A site media path or, in fixtures, an inline image. */
const imageSrc = z
  .string()
  .refine((v) => isMediaPath(v) || isDataImage(v), 'Use a /media/ path or a data:image/ URI')

/** Avatars may also be the site's own avatar, which next/image loads from Gravatar. */
const avatarSrc = z
  .string()
  .refine(
    (v) => isMediaPath(v) || isDataImage(v) || AVATAR_URL.test(v),
    'Use a /media/ path, a data:image/ URI or the site avatar'
  )

const dimension = z.number().int().min(1).max(20_000)

export const trailImageSchema = z.object({
  src: imageSrc,
  width: dimension,
  height: dimension,
  alt: z.string().max(LIMITS.short * 5),
})

export const trailAuthorSchema = z.object({
  name,
  handle: z.string().trim().min(1).max(LIMITS.name),
  url: httpsUrl,
  avatar: avatarSrc.nullable(),
})

const facetSchema = z.object({
  start: z.number().int().min(0),
  end: z.number().int().min(1),
  kind: z.enum(['link', 'mention', 'tag']),
})

export const blueskyPayloadSchema = z
  .object({
    author: trailAuthorSchema,
    text: z.string().max(LIMITS.text),
    facets: z.array(facetSchema).max(100),
    images: z.array(trailImageSchema).max(4),
    external: z
      .object({
        url: httpsUrl,
        domain: z.string().min(1).max(253),
        title: shortText,
        description: z.string().max(LIMITS.short * 5),
        thumb: trailImageSchema.nullable(),
      })
      .nullable(),
    quote: z
      .object({
        author: trailAuthorSchema,
        text: z.string().max(LIMITS.text),
        url: httpsUrl,
        occurredAt: isoTime,
      })
      .nullable(),
    threadMore: z.number().int().min(0).max(100),
    stats: z.object({ replies: count, reposts: count, likes: count }),
  })
  .superRefine((payload, ctx) => {
    let previousEnd = 0
    payload.facets.forEach((facet, i) => {
      if (facet.start < previousEnd || facet.end <= facet.start || facet.end > payload.text.length)
        ctx.addIssue({
          code: 'custom',
          path: ['facets', i],
          message: 'Facets must be sorted, non-empty, inside the text and not overlap',
        })
      previousEnd = facet.end
    })
  })

export const youtubePayloadSchema = z.object({
  videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  title: z.string().trim().min(1).max(LIMITS.short),
  channel: trailAuthorSchema,
  poster: trailImageSchema,
  durationSeconds: z.number().int().min(1).max(3600),
  stats: z.object({ views: count, likes: count, comments: count }),
})

export const photosPayloadSchema = z
  .object({
    title: shortText.nullable(),
    place: shortText.nullable(),
    photos: z.array(trailImageSchema).min(1).max(50),
    total: z.number().int().min(1).max(10_000),
    camera: z.string().max(LIMITS.name).nullable(),
  })
  .refine((payload) => payload.total >= payload.photos.length, {
    path: ['total'],
    message: 'total counts every photo in the moment',
  })

const rating = z.number().int().min(1).max(5)

export const mapsPayloadSchema = z.object({
  place: z.object({
    name: z.string().trim().min(1).max(LIMITS.short),
    category: z.string().max(LIMITS.name).nullable(),
    locality: z.string().max(LIMITS.short),
  }),
  reviewer: z.object({
    name,
    avatar: avatarSrc.nullable(),
    localGuide: z.boolean(),
    reviewCount: count.nullable(),
  }),
  rating,
  text: z.string().max(LIMITS.text),
  aspects: z.array(z.object({ label: z.string().min(1).max(60), rating })).max(12),
  photos: z.array(trailImageSchema).max(20),
  likes: count,
})

function entrySchema<S extends string, P extends z.ZodType>(source: S, payload: P) {
  return z.object({
    source: z.literal(source),
    id: z
      .string()
      .max(256)
      .refine((id) => id.startsWith(`${source}:`) && id.length > source.length + 1, {
        message: `The id is "${source}:" and the id at the source`,
      }),
    occurredAt: isoTime,
    href: httpsUrl.nullable(),
    lang: z.string().regex(LANG_TAG).optional(),
    size: z.enum(CARD_SIZES),
    payload,
  })
}

export const externalEntrySchema = z.discriminatedUnion('source', [
  entrySchema('bluesky', blueskyPayloadSchema),
  entrySchema('youtube', youtubePayloadSchema),
  entrySchema('google-photos', photosPayloadSchema),
  entrySchema('google-maps', mapsPayloadSchema),
]) satisfies z.ZodType<ExternalEntry>

/** Keeps the entries that pass the schema and drops the rest. */
export function parseExternalEntries(raw: readonly unknown[]): ExternalEntry[] {
  const entries: ExternalEntry[] = []
  for (const item of raw) {
    const result = externalEntrySchema.safeParse(item)
    if (result.success) entries.push(result.data)
    else {
      const id = (item as { id?: unknown } | null)?.id
      console.warn(`Dropped trail entry ${String(id)}: ${result.error.issues[0]?.message}`)
    }
  }
  return entries
}
