import { YOUTUBE_KINDS, type ExternalEntry, type StoredEntry } from './entry'
import {
  blueskyMedia,
  isOnSite,
  mapBlueskyMedia,
  type MediaSlot,
  type SlotChange,
} from './sources/bluesky/media'
import { blueskyMediaKey, isBlueskyMedia, MEDIA_KEY_PATTERN } from './sources/bluesky/urls'
import { withKind } from './sources/youtube/kind'
import {
  isOnSite as isOnSiteYouTube,
  mapYouTubeMedia,
  slotKey,
  youtubeMedia,
  type YouTubeSlot,
} from './sources/youtube/media'
import { YOUTUBE_KEY_PATTERN } from './sources/youtube/urls'

/*
 * A stored item may point at its source's images until they are copied to the site. Next to it
 * lives the record of the copies made so far; a visitor sees the item only once every image its
 * card shows has one, and only ever the copies.
 */

/** An image copied to the site: its media path (an inline image in fixtures) and real size. */
export interface MediaCopy {
  src: string
  width: number
  height: number
}

/**
 * The copies made for an item, by the key its source gives each remote image. For Bluesky that is
 * the blob, `<did>/<cid>`, which fresh data for the same post names again: a later sync that
 * rewrites the payload still finds every copy, and only a new image (a changed avatar) needs one.
 * For YouTube it is the video and the image's role (`<id>/thumbnail`, `<id>/frame`) or the
 * avatar's path without its size, which fresh data for the same video names again too.
 */
export type MediaCopies = Record<string, MediaCopy>

export type MediaRole =
  'avatar' | 'image' | 'link-thumb' | 'quote-avatar' | 'video-still' | 'thumbnail' | 'frame'

/** An image an item needs on the site: where to fetch it, and the key to record its copy under. */
export interface RemoteMedia {
  key: string
  url: string
  role: MediaRole
  /** 1-based, for a post's images. */
  position?: number
  /**
   * Where to copy from instead when the source has nothing at `url`: the middle of that image,
   * cut to the shape of the role (a Short's frame is 9:16), recorded under the same key.
   */
  fallback?: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const isDimension = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 20_000

/** The copy recorded under `key`, if it can be read. */
function copyOf(copies: unknown, key: string): MediaCopy | null {
  if (!isRecord(copies) || !Object.hasOwn(copies, key)) return null
  const copy = copies[key]
  if (!isRecord(copy) || typeof copy.src !== 'string') return null
  if (!isDimension(copy.width) || !isDimension(copy.height)) return null
  return { src: copy.src, width: copy.width, height: copy.height }
}

/** The readable part of a stored record of copies; undefined when nothing in it can be read. */
export function readCopies(value: unknown): MediaCopies | undefined {
  if (!isRecord(value)) return undefined
  const copies: MediaCopies = {}
  for (const key of Object.keys(value)) {
    const copy = copyOf(value, key)
    if (copy) copies[key] = copy
  }
  return Object.keys(copies).length > 0 ? copies : undefined
}

/**
 * The remote images an entry needs on the site, once each, and the paths of image sources that
 * are neither on the site nor of a shape its source allows (which make the item unusable).
 */
export function remoteMedia(entry: Pick<StoredEntry, 'source' | 'payload'>): {
  media: RemoteMedia[]
  refused: string[]
} {
  if (entry.source === 'bluesky') return blueskyMedia(entry.payload)
  if (entry.source === 'youtube') return youtubeMedia(entry.payload)
  return { media: [], refused: [] }
}

/** The images of `entry` that have no copy yet; null when one of them can never be copied. */
export function missingCopies(
  entry: Pick<StoredEntry, 'source' | 'payload'>,
  copies: unknown
): RemoteMedia[] | null {
  const { media, refused } = remoteMedia(entry)
  if (refused.length > 0) return null
  return media.filter((item) => !copyOf(copies, item.key))
}

/** A key a copy may be recorded under, of any source: a junk filter, not a check of the item. */
export const isCopyKey = (key: unknown): key is string =>
  typeof key === 'string' && (MEDIA_KEY_PATTERN.test(key) || YOUTUBE_KEY_PATTERN.test(key))

/**
 * Every remote image of `entry` the site may copy, once each: the ones its card needs and, for
 * YouTube, the picture the other kind of card draws too, so that the owner's correction of Short
 * or video can have its copy before it is saved. Null when one of its images is at an address of
 * a shape the site does not copy from.
 */
export function copyableMedia(
  entry: Pick<StoredEntry, 'source' | 'payload'>
): RemoteMedia[] | null {
  if (entry.source !== 'youtube') {
    const { media, refused } = remoteMedia(entry)
    return refused.length > 0 ? null : media
  }
  const media = new Map<string, RemoteMedia>()
  for (const kind of YOUTUBE_KINDS) {
    const each = youtubeMedia(withKind(entry.payload, kind))
    if (each.refused.length > 0) return null
    for (const image of each.media) if (!media.has(image.key)) media.set(image.key, image)
  }
  return [...media.values()]
}

/** The images of `entry` the site may copy that have no copy yet; null as `copyableMedia`. */
export function uncopiedMedia(
  entry: Pick<StoredEntry, 'source' | 'payload'>,
  copies: unknown
): RemoteMedia[] | null {
  return copyableMedia(entry)?.filter((item) => !copyOf(copies, item.key)) ?? null
}

function copied(slot: MediaSlot, copies: unknown): SlotChange | null {
  const key = isBlueskyMedia(slot.kind, slot.src) ? blueskyMediaKey(slot.src) : null
  const copy = key ? copyOf(copies, key) : null
  return copy ? { src: copy.src, width: copy.width, height: copy.height } : null
}

function copiedYouTube(slot: YouTubeSlot, videoId: unknown, copies: unknown): MediaCopy | null {
  const key = slotKey(slot, videoId)
  return key ? copyOf(copies, key) : null
}

const videoIdOf = (payload: unknown) => (isRecord(payload) ? payload.videoId : undefined)

/** True when a visitor could see the slot's image: it is on the site, or it has a copy. */
export const isPublicReady = (slot: MediaSlot, copies: unknown) =>
  isOnSite(slot) || copied(slot, copies) !== null

/** `isPublicReady` for an image of a YouTube item about the video `videoId`. */
export const isYouTubePublicReady = (slot: YouTubeSlot, videoId: unknown, copies: unknown) =>
  isOnSiteYouTube(slot) || copiedYouTube(slot, videoId, copies) !== null

/**
 * The entry a visitor may see: every remote image its card shows replaced by its copy, with the
 * copy's size, and one it does not show and has no copy left out. Null when one it shows has no
 * copy, or one is neither on the site nor of a shape its source allows.
 */
export function withCopies(entry: StoredEntry, copies: unknown): ExternalEntry | null {
  if (entry.source === 'youtube') {
    const videoId = videoIdOf(entry.payload)
    const payload = mapYouTubeMedia(entry.payload, (slot) => {
      if (isOnSiteYouTube(slot)) return 'keep'
      const copy = copiedYouTube(slot, videoId, copies)
      if (copy) return copy
      return slot.needed || !slotKey(slot, videoId) ? 'refuse' : 'drop'
    })
    return payload ? ({ ...entry, payload } as ExternalEntry) : null
  }
  if (entry.source !== 'bluesky') return entry
  const payload = mapBlueskyMedia(entry.payload, (slot) =>
    isOnSite(slot) ? 'keep' : (copied(slot, copies) ?? 'refuse')
  )
  return payload ? ({ ...entry, payload } as ExternalEntry) : null
}

/**
 * The entry as the admin previews it: copies where there are some, the source's own images for
 * the rest. Those keep the size their source gave, or 1×1 where it gave none: the cards fill
 * their media boxes, so the size never lays anything out. Only the admin's preview may render
 * it (see `RemoteMediaPreview`); the public cards refuse remote images.
 */
export function withCopiesForPreview(entry: StoredEntry, copies: unknown): ExternalEntry {
  if (entry.source === 'youtube') {
    const videoId = videoIdOf(entry.payload)
    const payload = mapYouTubeMedia(entry.payload, (slot) => {
      const copy = copiedYouTube(slot, videoId, copies)
      if (copy) return copy
      if (slot.kind === 'avatar' || !slotKey(slot, videoId)) return 'keep'
      return { src: slot.src as string, ...(slot.size ?? { width: 1, height: 1 }) }
    })
    return { ...entry, payload } as ExternalEntry
  }
  if (entry.source !== 'bluesky') return entry
  const payload = mapBlueskyMedia(entry.payload, (slot) => {
    const copy = copied(slot, copies)
    if (copy) return copy
    if (slot.kind === 'avatar' || !isBlueskyMedia(slot.kind, slot.src)) return 'keep'
    return { src: slot.src, ...(slot.size ?? { width: 1, height: 1 }) }
  })
  return { ...entry, payload } as ExternalEntry
}
