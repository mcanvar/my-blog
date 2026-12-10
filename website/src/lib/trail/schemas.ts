import { z } from 'zod'
import { CARD_SIZES, YOUTUBE_KINDS, type ExternalEntry, type StoredEntry } from './entry'
import { isPublicAvatar, isPublicImage } from './media-src'
import { isBlueskyMedia, type BlueskyMediaKind } from './sources/bluesky/urls'
import {
  isYouTubeMedia,
  VIDEO_ID_PATTERN,
  youtubeMediaVideo,
  type YouTubeMediaKind,
} from './sources/youtube/urls'

/*
 * Guards for external entries: checked when the trail reads them, and by the sync adapters before
 * they write. Everything a card renders comes through here as plain data. A stored entry may
 * still point at its source's images (`storedEntrySchema`); a visitor only ever gets one that
 * passes `externalEntrySchema`, with every image on the site.
 */

const LIMITS = {
  name: 120,
  short: 200,
  text: 5000,
  url: 2048,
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

/** A site media path or, in fixtures, an inline image. */
const imageSrc = z.string().refine(isPublicImage, 'Use a /media/ path or a data:image/ URI')

/** Avatars may also be the site's own avatar, which next/image loads from Gravatar. */
const avatarSrc = z
  .string()
  .refine(isPublicAvatar, 'Use a /media/ path, a data:image/ URI or the site avatar')

const dimension = z.number().int().min(1).max(20_000)
const alt = z.string().max(LIMITS.short * 5)

export const trailImageSchema = z.object({
  src: imageSrc,
  width: dimension,
  height: dimension,
  alt,
})

function author(avatar: z.ZodType<string>) {
  return z.object({
    name,
    handle: z.string().trim().min(1).max(LIMITS.name),
    url: httpsUrl,
    avatar: avatar.nullable(),
  })
}

export const trailAuthorSchema = author(avatarSrc)

const REMOTE_NAMES: Record<BlueskyMediaKind, string> = {
  avatar: 'a Bluesky avatar',
  image: 'a Bluesky image',
  thumb: 'a Bluesky link thumbnail',
  'video-still': 'a Bluesky video still',
}

/** Stored: as on the site, or the address of one shape of Bluesky image. */
const storedAvatarSrc = z
  .string()
  .refine(
    (v) => isPublicAvatar(v) || isBlueskyMedia('avatar', v),
    `Use a /media/ path, a data:image/ URI, the site avatar or ${REMOTE_NAMES.avatar}`
  )

/** Stored: on the site with its size, or at Bluesky with the size Bluesky gave, if any. */
function storedImageSchema(kind: BlueskyMediaKind) {
  return z
    .object({
      src: z
        .string()
        .refine(
          (v) => isPublicImage(v) || isBlueskyMedia(kind, v),
          `Use a /media/ path, a data:image/ URI or ${REMOTE_NAMES[kind]}`
        ),
      width: dimension.optional(),
      height: dimension.optional(),
      alt,
    })
    .refine(
      (image) => isBlueskyMedia(kind, image.src) || (image.width && image.height),
      'An image on the site needs its width and height'
    )
}

const facetSchema = z.object({
  start: z.number().int().min(0),
  end: z.number().int().min(1),
  kind: z.enum(['link', 'mention', 'tag']),
})

function blueskyPayload<Image extends z.ZodType>(
  images: Record<'image' | 'thumb' | 'still', Image>,
  people: z.ZodType<z.output<typeof trailAuthorSchema>>
) {
  return z
    .object({
      author: people,
      text: z.string().max(LIMITS.text),
      facets: z.array(facetSchema).max(100),
      images: z.array(images.image).max(4),
      external: z
        .object({
          url: httpsUrl,
          domain: z.string().min(1).max(253),
          title: shortText,
          description: z.string().max(LIMITS.short * 5),
          thumb: images.thumb.nullable(),
        })
        .nullable(),
      quote: z
        .object({
          author: people,
          text: z.string().max(LIMITS.text),
          url: httpsUrl,
          occurredAt: isoTime,
        })
        .nullable(),
      // Rows stored before videos were read have no `video`.
      video: z.object({ still: images.still }).nullable().default(null),
      threadMore: z.number().int().min(0).max(100),
      stats: z.object({ replies: count, reposts: count, likes: count }),
    })
    .superRefine((payload, ctx) => {
      let previousEnd = 0
      payload.facets.forEach((facet, i) => {
        if (
          facet.start < previousEnd ||
          facet.end <= facet.start ||
          facet.end > payload.text.length
        )
          ctx.addIssue({
            code: 'custom',
            path: ['facets', i],
            message: 'Facets must be sorted, non-empty, inside the text and not overlap',
          })
        previousEnd = facet.end
      })
    })
}

export const blueskyPayloadSchema = blueskyPayload(
  { image: trailImageSchema, thumb: trailImageSchema, still: trailImageSchema },
  trailAuthorSchema
)

/** A Bluesky payload as the adapter writes it and the admin reads it. */
export const storedBlueskyPayloadSchema = blueskyPayload(
  {
    image: storedImageSchema('image'),
    thumb: storedImageSchema('thumb'),
    still: storedImageSchema('video-still'),
  },
  author(storedAvatarSrc)
)

/** The longest description a YouTube card shows, in UTF-16 units. */
export const YOUTUBE_DESCRIPTION_MAX = 300
/** YouTube's longest upload is 12 hours; a stream's recording may run longer. */
const YOUTUBE_DURATION_MAX = 86_400

const YOUTUBE_REMOTE_NAMES: Record<YouTubeMediaKind, string> = {
  thumbnail: 'a YouTube thumbnail',
  frame: 'a YouTube Short’s frame',
  avatar: 'a YouTube channel avatar',
}

/** Stored: on the site with its size, or at YouTube with the size YouTube gave, if any. */
function storedYouTubeImage(kind: 'thumbnail' | 'frame') {
  return z
    .object({
      src: z
        .string()
        .refine(
          (v) => isPublicImage(v) || isYouTubeMedia(kind, v),
          `Use a /media/ path, a data:image/ URI or ${YOUTUBE_REMOTE_NAMES[kind]}`
        ),
      width: dimension.optional(),
      height: dimension.optional(),
      alt,
    })
    .refine(
      (image) => isYouTubeMedia(kind, image.src) || (image.width && image.height),
      'An image on the site needs its width and height'
    )
}

const storedYouTubeAvatarSrc = z
  .string()
  .refine(
    (v) => isPublicAvatar(v) || isYouTubeMedia('avatar', v),
    `Use a /media/ path, a data:image/ URI, the site avatar or ${YOUTUBE_REMOTE_NAMES.avatar}`
  )

/** The pictures of a YouTube payload, whatever the shape of their images. */
interface Pictures {
  kind: string
  videoId: string
  thumbnail: { src: string } | null
  frame: { src: string } | null
}

function youtubePayload<Image extends z.ZodType<{ src: string }>>(
  images: Record<'thumbnail' | 'frame', Image>,
  channel: z.ZodType<z.output<typeof trailAuthorSchema>>
) {
  return z
    .object({
      videoId: z.string().regex(VIDEO_ID_PATTERN),
      kind: z.enum(YOUTUBE_KINDS),
      title: z.string().trim().min(1).max(LIMITS.short),
      description: z.string().max(YOUTUBE_DESCRIPTION_MAX),
      channel,
      thumbnail: images.thumbnail.nullable(),
      frame: images.frame.nullable(),
      durationSeconds: z.number().int().min(1).max(YOUTUBE_DURATION_MAX),
      stats: z.object({ views: count, likes: count }),
    })
    .superRefine((value, ctx) => {
      const payload = value as unknown as Pictures
      const drawn =
        payload.kind === 'short' ? (payload.frame ?? payload.thumbnail) : payload.thumbnail
      if (!drawn)
        ctx.addIssue({
          code: 'custom',
          path: [payload.kind === 'short' ? 'frame' : 'thumbnail'],
          message:
            'The card needs its image: a video its thumbnail, a Short its frame or thumbnail',
        })
      for (const field of ['thumbnail', 'frame'] as const) {
        const video = youtubeMediaVideo(payload[field]?.src)
        if (video !== null && video !== payload.videoId)
          ctx.addIssue({
            code: 'custom',
            path: [field, 'src'],
            message: 'The image is of another video',
          })
      }
    })
}

export const youtubePayloadSchema = youtubePayload(
  { thumbnail: trailImageSchema, frame: trailImageSchema },
  trailAuthorSchema
)

/** A YouTube payload as the adapter writes it and the admin reads it. */
export const storedYouTubePayloadSchema = youtubePayload(
  { thumbnail: storedYouTubeImage('thumbnail'), frame: storedYouTubeImage('frame') },
  author(storedYouTubeAvatarSrc)
)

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

export const storedBlueskyEntrySchema = entrySchema('bluesky', storedBlueskyPayloadSchema)
export const storedYouTubeEntrySchema = entrySchema('youtube', storedYouTubePayloadSchema)

/** What a stored entry may hold: its source's images not copied yet, of the shapes it allows. */
export const storedEntrySchema = z.discriminatedUnion('source', [
  storedBlueskyEntrySchema,
  storedYouTubeEntrySchema,
  entrySchema('google-photos', photosPayloadSchema),
  entrySchema('google-maps', mapsPayloadSchema),
]) satisfies z.ZodType<StoredEntry>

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
