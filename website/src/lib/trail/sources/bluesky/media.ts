import type { MediaRole, RemoteMedia } from '../../copies'
import { isPublicAvatar, isPublicImage } from '../../media-src'
import { blueskyMediaKey, isBlueskyMedia, type BlueskyMediaKind } from './urls'

/*
 * Every image a Bluesky card shows, wherever it is in the payload. Stored payloads are only as
 * well-formed as whoever wrote them, so nothing here may throw on one.
 */

export interface MediaSlot {
  kind: BlueskyMediaKind
  role: MediaRole
  /** 1-based, for post images. */
  position?: number
  /** Where it is in the payload, as the schema names paths. */
  path: string
  src: unknown
  /** The size stored with it, when both sides are. */
  size?: { width: number; height: number }
}

/** What becomes of a slot: its new source and size, `keep` to leave it, or `refuse`. */
export type SlotChange = { src: string; width?: number; height?: number } | 'keep' | 'refuse'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

const isDimension = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 20_000

/**
 * The payload with each image slot changed by `change`, in a fixed order (the author's avatar,
 * the post's images, the link card's thumbnail, the quoted author's avatar, the video's still),
 * or null when `change` refuses one. Missing or malformed parts are left as they are.
 */
export function mapBlueskyMedia(
  payload: unknown,
  change: (slot: MediaSlot) => SlotChange
): unknown {
  if (!isRecord(payload)) return payload
  let refused = false
  const apply = (slot: MediaSlot) => {
    const result = change(slot)
    if (result === 'refuse') refused = true
    return typeof result === 'object' ? result : null
  }
  const person = (value: unknown, role: MediaRole, path: string) => {
    if (!isRecord(value) || value.avatar === null || value.avatar === undefined) return value
    const next = apply({ kind: 'avatar', role, path: `${path}.avatar`, src: value.avatar })
    return next ? { ...value, avatar: next.src } : value
  }
  const image = (
    value: unknown,
    kind: BlueskyMediaKind,
    role: MediaRole,
    path: string,
    position?: number
  ) => {
    const src = isRecord(value) ? value.src : undefined
    const size =
      isRecord(value) && isDimension(value.width) && isDimension(value.height)
        ? { width: value.width, height: value.height }
        : undefined
    const next = apply({ kind, role, path: `${path}.src`, src, position, size })
    return next && isRecord(value) ? { ...value, ...next } : value
  }

  const next: Record<string, unknown> = {
    ...payload,
    author: person(payload.author, 'avatar', 'author'),
  }
  if (Array.isArray(payload.images)) {
    next.images = payload.images.map((value, i) =>
      image(value, 'image', 'image', `images.${i}`, i + 1)
    )
  }
  const { external, quote, video } = payload
  if (isRecord(external) && external.thumb !== null && external.thumb !== undefined) {
    next.external = {
      ...external,
      thumb: image(external.thumb, 'thumb', 'link-thumb', 'external.thumb'),
    }
  }
  if (isRecord(quote)) {
    next.quote = { ...quote, author: person(quote.author, 'quote-avatar', 'quote.author') }
  }
  if (isRecord(video)) {
    next.video = {
      ...video,
      still: image(video.still, 'video-still', 'video-still', 'video.still'),
    }
  }
  return refused ? null : next
}

/** True when the slot's image is already on the site (or the site's own avatar). */
export const isOnSite = (slot: MediaSlot) =>
  typeof slot.src === 'string' &&
  (slot.kind === 'avatar' ? isPublicAvatar(slot.src) : isPublicImage(slot.src))

/**
 * Every remote image the payload needs on the site before it can be public, once each, and the
 * paths of sources that are neither on the site nor a shape the site copies from (an item with
 * any of those is unusable: nothing of it is fetched).
 */
export function blueskyMedia(payload: unknown): { media: RemoteMedia[]; refused: string[] } {
  const media = new Map<string, RemoteMedia>()
  const refused: string[] = []
  mapBlueskyMedia(payload, (slot) => {
    const key = isBlueskyMedia(slot.kind, slot.src) ? blueskyMediaKey(slot.src) : null
    if (key) {
      if (!media.has(key)) {
        const { role, position } = slot
        media.set(key, { key, url: slot.src as string, role, ...(position ? { position } : {}) })
      }
    } else if (!isOnSite(slot)) refused.push(slot.path)
    return 'keep'
  })
  return { media: [...media.values()], refused }
}
