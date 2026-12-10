import { RESPONSIVE_MARKER, variantPath, variantWidths } from '../content/media'
import { MAX_IMAGE_HEIGHT, MAX_IMAGE_WIDTH, mediaFilesFor } from '../media/paths'
import { readCopies, type MediaRole, type RemoteMedia } from './copies'
import type { TrailItem } from './item'
import { MEDIA_KEY_PATTERN } from './sources/bluesky/urls'

/*
 * Where the copy of an item's image goes on the site, and at what size. Names follow from the item
 * and the image's key alone, so copying the same image again lands on the same files: an item's
 * own images go under the year it happened, named by its record key and the blob; avatars, which
 * many items share, once per blob.
 */

export const TRAIL_MEDIA_PREFIX = '/media/trail/'
export const isTrailMediaPath = (path: string) => path.startsWith(TRAIL_MEDIA_PREFIX)

/** Avatars are drawn 36 and 16 CSS pixels wide; next/image asks for at most 96 pixels (2×). */
export const AVATAR_COPY_SIZE = 128
/** A link card's image is drawn about 300 CSS pixels wide at most, on any screen: 3× is 900. */
export const LINK_THUMB_MAX_WIDTH = 960
/** File names carry the size with two digits a side at least (see `dimensionsFromPath`). */
export const MIN_COPY_SIDE = 10

export interface CopySize {
  width: number
  height: number
}

const isAvatar = (role: MediaRole) => role === 'avatar' || role === 'quote-avatar'
const maxWidth = (role: MediaRole) =>
  role === 'link-thumb' ? LINK_THUMB_MAX_WIDTH : MAX_IMAGE_WIDTH

/** True when a copy for `role` may have this size. */
export function isCopySize(role: MediaRole, { width, height }: CopySize): boolean {
  if (!Number.isInteger(width) || !Number.isInteger(height)) return false
  if (isAvatar(role)) return width === AVATAR_COPY_SIZE && height === AVATAR_COPY_SIZE
  return (
    width >= MIN_COPY_SIDE &&
    height >= MIN_COPY_SIDE &&
    width <= maxWidth(role) &&
    height <= MAX_IMAGE_HEIGHT
  )
}

/**
 * The size a copy is made at, from the image's own pixel size: avatars a fixed square, post images
 * and video stills by the rules for post images, link-card images as wide as the card needs. Null
 * when the site does not copy an image of that size.
 */
export function copySize(role: MediaRole, source: CopySize): CopySize | null {
  if (isAvatar(role)) return { width: AVATAR_COPY_SIZE, height: AVATAR_COPY_SIZE }
  if (!(source.width > 0 && source.height > 0)) return null
  const width = Math.min(maxWidth(role), source.width)
  const size = { width, height: Math.round((source.height * width) / source.width) }
  return isCopySize(role, size) ? size : null
}

export interface CopyPlan {
  /** The copy as the record holds it. */
  path: string
  /** Every file of it: the copy, then its smaller copies for `srcset`. */
  files: { path: string; width: number }[]
}

const RKEY = /^[A-Za-z0-9]{1,64}$/

/** `/media/trail/bluesky/<year>/<rkey>-`: where the item's own images go; null when it has none. */
function ownStem(item: Pick<TrailItem, 'id' | 'entry'>): string | null {
  if (item.entry.source !== 'bluesky') return null
  const rkey = item.id.startsWith('bluesky:') ? item.id.slice('bluesky:'.length) : ''
  const year = new Date(item.entry.occurredAt).getUTCFullYear()
  if (!RKEY.test(rkey) || !(year >= 2000 && year <= 9999)) return null
  return `${TRAIL_MEDIA_PREFIX}bluesky/${year}/${rkey}-`
}

const blobOf = (key: string) => MEDIA_KEY_PATTERN.exec(key)?.[2] ?? null

/** Where the copy of `media` at `size` goes, with every file it needs; null when it has no name. */
export function copyPlan(
  item: Pick<TrailItem, 'id' | 'entry'>,
  media: Pick<RemoteMedia, 'key' | 'role'>,
  size: CopySize
): CopyPlan | null {
  const blob = blobOf(media.key)
  if (!blob || item.entry.source !== 'bluesky' || !isCopySize(media.role, size)) return null
  const name = `${size.width}x${size.height}.webp`
  if (isAvatar(media.role)) {
    const path = `${TRAIL_MEDIA_PREFIX}bluesky/avatars/${blob}-${name}`
    return { path, files: [{ path, width: size.width }] }
  }
  const stem = ownStem(item)
  if (!stem) return null
  if (media.role === 'link-thumb') {
    const path = `${stem}${blob}-${name}`
    return { path, files: [{ path, width: size.width }] }
  }
  const path = `${stem}${blob}${RESPONSIVE_MARKER}${name}`
  return {
    path,
    files: [
      { path, width: size.width },
      ...variantWidths(size.width).map((width) => ({ path: variantPath(path, width), width })),
    ],
  }
}

/** The size a copy's path names; null when it names none. */
export function copyPathSize(path: string): CopySize | null {
  const match = /-([1-9]\d{1,4})x([1-9]\d{1,4})\.webp$/.exec(path)
  return match ? { width: Number(match[1]), height: Number(match[2]) } : null
}

/**
 * The recorded copies of the item's own images: never an avatar (other items show it) and never a
 * file named for another item.
 */
export function ownCopies(item: Pick<TrailItem, 'id' | 'entry' | 'copies'>): string[] {
  const stem = ownStem(item)
  if (!stem) return []
  return Object.entries(readCopies(item.copies) ?? {}).flatMap(([key, { src }]) => {
    const blob = blobOf(key)
    const size = copyPathSize(src)
    if (!blob || !size) return []
    const name = `${size.width}x${size.height}.webp`
    const own = [`${stem}${blob}-${name}`, `${stem}${blob}${RESPONSIVE_MARKER}${name}`]
    return own.includes(src) ? [src] : []
  })
}

/** Every file of the item's own copies, with their smaller copies: what deleting it deletes. */
export function ownCopyFiles(item: Pick<TrailItem, 'id' | 'entry' | 'copies'>): string[] {
  return [...new Set(ownCopies(item).flatMap(mediaFilesFor))]
}
