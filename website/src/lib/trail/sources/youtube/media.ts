import type { MediaRole, RemoteMedia } from '../../copies'
import { isPublicAvatar, isPublicImage } from '../../media-src'
import { isYouTubeMedia, youtubeMediaKey, youtubeMediaVideo, type YouTubeMediaKind } from './urls'

/*
 * Every image a YouTube card may show: the channel's avatar, the video's 16:9 thumbnail and a
 * Short's vertical frame. The card draws one of the two pictures, so only that one (and the
 * avatar) must be on the site before the item can be public. Stored payloads are only as
 * well-formed as whoever wrote them, so nothing here may throw on one.
 */

export interface YouTubeSlot {
  kind: YouTubeMediaKind
  role: MediaRole
  /** Where it is in the payload, as the schema names paths. */
  path: string
  src: unknown
  /** The size stored with it, when both sides are. */
  size?: { width: number; height: number }
  /** True when the card shows it: the avatar, and the picture the card draws. */
  needed: boolean
}

/** What becomes of a slot: its new source and size, `keep`, `drop` (to null) or `refuse`. */
export type YouTubeSlotChange =
  { src: string; width?: number; height?: number } | 'keep' | 'drop' | 'refuse'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const isDimension = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 20_000

/** The picture the card draws: a Short's frame when it has one, the thumbnail otherwise. */
export function drawnPicture(payload: unknown): 'thumbnail' | 'frame' {
  if (!isRecord(payload)) return 'thumbnail'
  return payload.kind === 'short' && isRecord(payload.frame) ? 'frame' : 'thumbnail'
}

/**
 * The payload with each image slot changed by `change`, in a fixed order (the channel's avatar,
 * the thumbnail, the frame), or null when `change` refuses one. Missing or malformed parts are
 * left as they are.
 */
export function mapYouTubeMedia(
  payload: unknown,
  change: (slot: YouTubeSlot) => YouTubeSlotChange
): unknown {
  if (!isRecord(payload)) return payload
  let refused = false
  const drawn = drawnPicture(payload)
  const next: Record<string, unknown> = { ...payload }

  const { channel } = payload
  if (isRecord(channel) && channel.avatar !== null && channel.avatar !== undefined) {
    const result = change({
      kind: 'avatar',
      role: 'avatar',
      path: 'channel.avatar',
      src: channel.avatar,
      needed: true,
    })
    if (result === 'refuse') refused = true
    else if (result === 'drop') next.channel = { ...channel, avatar: null }
    else if (typeof result === 'object') next.channel = { ...channel, avatar: result.src }
  }

  for (const field of ['thumbnail', 'frame'] as const) {
    const value = payload[field]
    if (value === null || value === undefined) continue
    const src = isRecord(value) ? value.src : undefined
    const size =
      isRecord(value) && isDimension(value.width) && isDimension(value.height)
        ? { width: value.width, height: value.height }
        : undefined
    const result = change({
      kind: field,
      role: field,
      path: `${field}.src`,
      src,
      size,
      needed: field === drawn,
    })
    if (result === 'refuse') refused = true
    else if (result === 'drop') next[field] = null
    else if (typeof result === 'object' && isRecord(value)) next[field] = { ...value, ...result }
  }
  return refused ? null : next
}

/** True when the slot's image is already on the site (or, for the avatar, the site's own). */
export const isOnSite = (slot: Pick<YouTubeSlot, 'kind' | 'src'>) =>
  typeof slot.src === 'string' &&
  (slot.kind === 'avatar' ? isPublicAvatar(slot.src) : isPublicImage(slot.src))

/** The copy key of a slot at YouTube, of the payload's own video; null for anything else. */
export function slotKey(slot: Pick<YouTubeSlot, 'kind' | 'src'>, videoId: unknown): string | null {
  if (!isYouTubeMedia(slot.kind, slot.src)) return null
  if (slot.kind !== 'avatar' && youtubeMediaVideo(slot.src) !== videoId) return null
  return youtubeMediaKey(slot.src)
}

/**
 * The remote images the payload needs on the site before it can be public, once each (the
 * avatar and the picture the card draws), and the paths of sources that are neither on the site
 * nor a shape the site copies from (an item with any of those is unusable: nothing of it is
 * fetched). A Short's frame names the thumbnail as its fallback: YouTube may have no frame for it.
 */
export function youtubeMedia(payload: unknown): { media: RemoteMedia[]; refused: string[] } {
  const media: RemoteMedia[] = []
  const refused: string[] = []
  const videoId = isRecord(payload) ? payload.videoId : undefined
  const thumbnail = isRecord(payload) && isRecord(payload.thumbnail) ? payload.thumbnail.src : null
  mapYouTubeMedia(payload, (slot) => {
    const key = slotKey(slot, videoId)
    if (!key) {
      if (!isOnSite(slot)) refused.push(slot.path)
    } else if (slot.needed && !media.some((m) => m.key === key)) {
      const fallback =
        slot.kind === 'frame' && slotKey({ kind: 'thumbnail', src: thumbnail }, videoId)
          ? { fallback: thumbnail as string }
          : {}
      media.push({ key, url: slot.src as string, role: slot.role, ...fallback })
    }
    return 'keep'
  })
  return { media, refused }
}
