import { RESPONSIVE_MARKER, variantPath, variantWidths } from '../content/media'
import { MAX_IMAGE_HEIGHT, MAX_IMAGE_WIDTH, mediaFilesFor } from '../media/paths'
import { readCopies, type MediaRole, type RemoteMedia } from './copies'
import type { TrailItem } from './item'
import { MEDIA_KEY_PATTERN } from './sources/bluesky/urls'
import { VIDEO_ID_PATTERN, YOUTUBE_KEY_PATTERN } from './sources/youtube/urls'

/*
 * Where the copy of an item's image goes on the site, and at what size. Names follow from the item
 * and the image's key alone, so copying the same image again lands on the same files: an item's
 * own images go under the year it happened, named by its id at the source and the image's key;
 * avatars, which many items share, once per avatar.
 */

export const TRAIL_MEDIA_PREFIX = '/media/trail/'
export const isTrailMediaPath = (path: string) => path.startsWith(TRAIL_MEDIA_PREFIX)

/** Avatars are drawn 36 and 16 CSS pixels wide; next/image asks for at most 96 pixels (2×). */
export const AVATAR_COPY_SIZE = 128
/** A link card's image is drawn about 300 CSS pixels wide at most, on any screen: 3× is 900. */
export const LINK_THUMB_MAX_WIDTH = 960
/**
 * A YouTube video's thumbnail is drawn 16:9, at most 38rem (608 CSS pixels) wide: 1280, YouTube's
 * largest, covers it at 2×.
 */
export const THUMBNAIL_MAX_WIDTH = 1280
/** A Short's frame is drawn 9:16, a few hundred CSS pixels wide; YouTube's frames are 720 wide. */
export const FRAME_MAX_WIDTH = 720
/** File names carry the size with two digits a side at least (see `dimensionsFromPath`). */
export const MIN_COPY_SIDE = 10

export interface CopySize {
  width: number
  height: number
}

/** The part of a source image a copy is drawn from. */
export interface CopyArea extends CopySize {
  x: number
  y: number
}

/** The shape a copy of these roles always has, width to height: the card's box for them. */
const SHAPES: Partial<Record<MediaRole, [number, number]>> = { thumbnail: [16, 9], frame: [9, 16] }

const isAvatar = (role: MediaRole) => role === 'avatar' || role === 'quote-avatar'
const MAX_WIDTHS: Partial<Record<MediaRole, number>> = {
  'link-thumb': LINK_THUMB_MAX_WIDTH,
  thumbnail: THUMBNAIL_MAX_WIDTH,
  frame: FRAME_MAX_WIDTH,
}
const maxWidth = (role: MediaRole) => MAX_WIDTHS[role] ?? MAX_IMAGE_WIDTH
const shapedHeight = (width: number, [w, h]: [number, number]) => Math.round((width * h) / w)

/** True when a copy for `role` may have this size. */
export function isCopySize(role: MediaRole, { width, height }: CopySize): boolean {
  if (!Number.isInteger(width) || !Number.isInteger(height)) return false
  if (isAvatar(role)) return width === AVATAR_COPY_SIZE && height === AVATAR_COPY_SIZE
  const shape = SHAPES[role]
  if (shape && height !== shapedHeight(width, shape)) return false
  return (
    width >= MIN_COPY_SIDE &&
    height >= MIN_COPY_SIDE &&
    width <= maxWidth(role) &&
    height <= MAX_IMAGE_HEIGHT
  )
}

/** The largest middle part of `source` in the shape `[w, h]`. */
function middle(source: CopySize, [w, h]: [number, number]): CopyArea {
  const width = Math.min(source.width, (source.height * w) / h)
  const height = (width * h) / w
  return { x: (source.width - width) / 2, y: (source.height - height) / 2, width, height }
}

/**
 * The size a copy is made at, from the image's own pixel size: avatars a fixed square, post images
 * and video stills by the rules for post images, link-card images as wide as the card needs, and a
 * YouTube thumbnail or Short's frame in the shape of the card's box for it (16:9 and 9:16), from
 * the middle of the image. Null when the site does not copy an image of that size.
 */
export function copySize(role: MediaRole, source: CopySize): CopySize | null {
  if (isAvatar(role)) return { width: AVATAR_COPY_SIZE, height: AVATAR_COPY_SIZE }
  if (!(source.width > 0 && source.height > 0)) return null
  const shape = SHAPES[role]
  if (shape) {
    const width = Math.min(maxWidth(role), Math.floor(middle(source, shape).width))
    const size = { width, height: shapedHeight(width, shape) }
    return isCopySize(role, size) ? size : null
  }
  const width = Math.min(maxWidth(role), source.width)
  const size = { width, height: Math.round((source.height * width) / source.width) }
  return isCopySize(role, size) ? size : null
}

/**
 * The part of the source image a copy at `size` is drawn from: an avatar's middle square, as the
 * cards crop it; the middle of a thumbnail or frame in the copy's own shape (a 4:3 thumbnail's
 * bars, or the sides of a 16:9 picture for a Short that has no frame); all of anything else.
 */
export function copyArea(role: MediaRole, source: CopySize, size: CopySize): CopyArea | undefined {
  if (isAvatar(role)) return middle(source, [1, 1])
  if (SHAPES[role]) return middle(source, [size.width, size.height])
  return undefined
}

export interface CopyPlan {
  /** The copy as the record holds it. */
  path: string
  /** Every file of it: the copy, then its smaller copies for `srcset`. */
  files: { path: string; width: number }[]
}

const RKEY = /^[A-Za-z0-9]{1,64}$/

/**
 * `/media/trail/<source>/<year>/<id>-`: where the item's own images go, by its id at the source
 * (a Bluesky record key, a YouTube video id); null when it has none.
 */
function ownStem(item: Pick<TrailItem, 'id' | 'entry'>): string | null {
  const { source } = item.entry
  const pattern = source === 'bluesky' ? RKEY : source === 'youtube' ? VIDEO_ID_PATTERN : null
  if (!pattern) return null
  const id = item.id.startsWith(`${source}:`) ? item.id.slice(source.length + 1) : ''
  const year = new Date(item.entry.occurredAt).getUTCFullYear()
  if (!pattern.test(id) || !(year >= 2000 && year <= 9999)) return null
  return `${TRAIL_MEDIA_PREFIX}${source}/${year}/${id}-`
}

const blobOf = (key: string) => MEDIA_KEY_PATTERN.exec(key)?.[2] ?? null

/** A copy and its smaller copies for `srcset`. */
function responsive(path: string, width: number): CopyPlan {
  return {
    path,
    files: [
      { path, width },
      ...variantWidths(width).map((w) => ({ path: variantPath(path, w), width: w })),
    ],
  }
}

/**
 * A YouTube item's copies: the channel's avatar once, under its own path; the video's thumbnail
 * or a Short's frame with the item's images, named by the video and the picture.
 */
function youtubePlan(
  item: Pick<TrailItem, 'id' | 'entry'>,
  media: Pick<RemoteMedia, 'key' | 'role'>,
  size: CopySize
): CopyPlan | null {
  const match = YOUTUBE_KEY_PATTERN.exec(media.key)
  if (!match) return null
  const [, video, picture, avatar] = match
  const name = `${size.width}x${size.height}.webp`
  if (avatar) {
    if (media.role !== 'avatar') return null
    const path = `${TRAIL_MEDIA_PREFIX}youtube/avatars/${avatar}-${name}`
    return { path, files: [{ path, width: AVATAR_COPY_SIZE }] }
  }
  const stem = ownStem(item)
  if (media.role !== picture || !stem?.endsWith(`/${video}-`)) return null
  return responsive(`${stem}${picture}${RESPONSIVE_MARKER}${name}`, size.width)
}

/** Where the copy of `media` at `size` goes, with every file it needs; null when it has no name. */
export function copyPlan(
  item: Pick<TrailItem, 'id' | 'entry'>,
  media: Pick<RemoteMedia, 'key' | 'role'>,
  size: CopySize
): CopyPlan | null {
  if (!isCopySize(media.role, size)) return null
  if (item.entry.source === 'youtube') return youtubePlan(item, media, size)
  const name = `${size.width}x${size.height}.webp`
  const blob = blobOf(media.key)
  if (!blob || item.entry.source !== 'bluesky') return null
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
  return responsive(`${stem}${blob}${RESPONSIVE_MARKER}${name}`, size.width)
}

/** The size a copy's path names; null when it names none. */
export function copyPathSize(path: string): CopySize | null {
  const match = /-([1-9]\d{1,4})x([1-9]\d{1,4})\.webp$/.exec(path)
  return match ? { width: Number(match[1]), height: Number(match[2]) } : null
}

/** The names an own image recorded under `key` may have, without the size: none for an avatar. */
function ownNames(item: Pick<TrailItem, 'id' | 'entry'>, stem: string, key: string): string[] {
  if (item.entry.source === 'youtube') {
    const match = YOUTUBE_KEY_PATTERN.exec(key)
    if (!match?.[1]) return []
    return [`${stem}${match[2]}${RESPONSIVE_MARKER}`]
  }
  const blob = blobOf(key)
  return blob ? [`${stem}${blob}-`, `${stem}${blob}${RESPONSIVE_MARKER}`] : []
}

/**
 * The recorded copies of the item's own images: never an avatar (other items show it) and never a
 * file named for another item.
 */
export function ownCopies(item: Pick<TrailItem, 'id' | 'entry' | 'copies'>): string[] {
  const stem = ownStem(item)
  if (!stem) return []
  return Object.entries(readCopies(item.copies) ?? {}).flatMap(([key, { src }]) => {
    const size = copyPathSize(src)
    if (!size) return []
    const name = `${size.width}x${size.height}.webp`
    return ownNames(item, stem, key).some((own) => `${own}${name}` === src) ? [src] : []
  })
}

/** Every file of the item's own copies, with their smaller copies: what deleting it deletes. */
export function ownCopyFiles(item: Pick<TrailItem, 'id' | 'entry' | 'copies'>): string[] {
  return [...new Set(ownCopies(item).flatMap(mediaFilesFor))]
}
