import { LOCALES, type Locale } from '../types'
import {
  missingCopies,
  readCopies,
  remoteMedia,
  withCopies,
  type MediaCopies,
  type RemoteMedia,
} from './copies'
import { YOUTUBE_KINDS, type CardSize, type StoredEntry, type YouTubeKind } from './entry'
import {
  captionsFor,
  localizedEntry,
  TRAIL_ITEM_STATUSES,
  unreadableContent,
  type PhotoCaptions,
  type TrailItem,
  type TrailItemStatus,
} from './item'
import { isMediaPath } from './media-src'
import { CAPTION_LIMITS, externalEntrySchema, LANG_TAG } from './schemas'
import { cardSizes, defaultCardSize } from './sizes'
import { withKind } from './sources/youtube/kind'
import { VIDEO_ID_PATTERN } from './sources/youtube/urls'
import { videoUrl } from './youtube-links'

/**
 * What the inbox may change. The payload is what the source said and is never edited, but for
 * the one thing the owner may correct in it: whether a YouTube item is a Short or a video.
 */
export interface TrailItemPatch {
  status?: TrailItemStatus
  /** YouTube only: which card shows it. Its link, its picture and, if need be, its size follow. */
  kind?: YouTubeKind
  size?: CardSize
  locales?: Locale[]
  /** Null removes it. */
  lang?: string | null
  /** Per trail; a trail left out keeps its words. */
  captions?: Partial<Record<Locale, PhotoCaptions>>
  /** Copies of the item's images to add to its record. A copy already recorded is never replaced. */
  copies?: MediaCopies
}

export type TrailItemChange =
  { ok: true; patch: TrailItemPatch; item: TrailItem } | { ok: false; reasons: string[] }

/** Thrown by the repositories when a change is refused. */
export class TrailItemChangeRefused extends Error {
  constructor(readonly reasons: string[]) {
    super(`Change refused: ${reasons.join(' ')}`)
    this.name = 'TrailItemChangeRefused'
  }
}

const TRAIL_NAMES: Record<Locale, string> = { tr: 'Turkish trail', en: 'English trail' }
const LANG_MAX = 35

const isLocale = (value: unknown): value is Locale => LOCALES.includes(value as Locale)

/** Trimmed and within the limits, or the reasons it is not. */
function checkCaptions(value: unknown, photos: number): PhotoCaptions | string[] {
  if (!value || typeof value !== 'object') return ['The captions are not readable.']
  const raw = value as Record<string, unknown>
  const problems: string[] = []
  const text = (field: 'title' | 'place'): string | null => {
    const v = raw[field]
    if (v === null || v === undefined) return null
    if (typeof v !== 'string') {
      problems.push(`The ${field} is not text.`)
      return null
    }
    const trimmed = v.trim()
    if (trimmed.length > CAPTION_LIMITS[field])
      problems.push(`The ${field} is longer than ${CAPTION_LIMITS[field]} characters.`)
    return trimmed || null
  }
  const title = text('title')
  const place = text('place')
  const alts: string[] = []
  if (!Array.isArray(raw.alts)) problems.push('The alt texts are missing.')
  else {
    if (raw.alts.length > photos) problems.push('There are more alt texts than photos.')
    raw.alts.forEach((alt, i) => {
      if (typeof alt !== 'string') problems.push(`Alt text ${i + 1} is not text.`)
      else if (alt.trim().length > CAPTION_LIMITS.alt)
        problems.push(`Alt text ${i + 1} is longer than ${CAPTION_LIMITS.alt} characters.`)
      alts.push(typeof alt === 'string' ? alt.trim() : '')
    })
  }
  return problems.length > 0 ? problems : { title, place, alts }
}

const unreadable = (what: string, consequence: string) =>
  `This item's stored content cannot be read (${what}), so ${consequence}.`

const MEDIA_NAMES: Record<RemoteMedia['role'], string> = {
  avatar: 'the avatar',
  image: 'image',
  'link-thumb': "the link card's image",
  'quote-avatar': "the quoted author's avatar",
  'video-still': "the video's still frame",
  thumbnail: "the video's thumbnail",
  frame: "the Short's frame",
}

const SOURCE_NAMES: Partial<Record<StoredEntry['source'], string>> = {
  bluesky: 'Bluesky',
  youtube: 'YouTube',
}

/** "image 2", "the avatar": an image of an item, as the owner would point at it. */
export const mediaName = ({ role, position }: Pick<RemoteMedia, 'role' | 'position'>) =>
  role === 'image' ? `image ${position ?? 1}` : MEDIA_NAMES[role]

/** "the avatar, image 1 and image 2". */
export function mediaList(media: Pick<RemoteMedia, 'role' | 'position'>[]): string {
  const names = media.map(mediaName)
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]!
}

/** Why the item's images keep it from being public; null when they are all on the site. */
function copyProblem(item: TrailItem): string | null {
  const missing = missingCopies(item.entry, item.copies)
  if (!missing) {
    const where = remoteMedia(item.entry).refused.join(', ')
    return unreadable(
      `an image is at an address the site does not copy from: ${where}`,
      'it cannot be approved. Hide it or delete it, then add it again from its source'
    )
  }
  if (missing.length === 0) return null
  const source = SOURCE_NAMES[item.entry.source] ?? 'its source'
  const them = missing.length === 1 ? 'it' : 'them'
  return `Not copied to the site yet: ${mediaList(missing)}. Copy ${them} from ${source}, then approve.`
}

/** A trail's words as far as they can be read, for each trail that has them. */
function readableCaptions(item: TrailItem): Partial<Record<Locale, PhotoCaptions>> {
  const captions: Partial<Record<Locale, PhotoCaptions>> = {}
  for (const locale of LOCALES) {
    const words = captionsFor(item, locale)
    if (words) captions[locale] = words
  }
  return captions
}

/** Why the item, as it would be stored, may not be public; empty when it may. */
function approvalProblems(item: TrailItem): string[] {
  const missing = unreadableContent(item.entry)
  if (missing) {
    return [
      unreadable(
        missing,
        'it cannot be approved. Hide it or delete it, then add it again from its source'
      ),
    ]
  }
  if (item.locales.length === 0) return ['An approved item needs at least one trail.']
  const copies = copyProblem(item)
  const problems: string[] = copies ? [copies] : []
  for (const locale of item.locales) {
    const trail = TRAIL_NAMES[locale]
    if (item.entry.source === 'google-photos') {
      const captions = captionsFor(item, locale)
      const photos = item.entry.payload.photos.length
      if (!captions) {
        problems.push(`${trail}: the photo needs its title, place and alt text for this trail.`)
        continue
      }
      for (let i = 0; i < photos; i++) {
        if (!captions.alts[i]?.trim()) {
          problems.push(
            photos === 1
              ? `${trail}: the photo needs an alt text.`
              : `${trail}: photo ${i + 1} needs an alt text.`
          )
        }
      }
    }
    const entry = withCopies(localizedEntry(item, locale), item.copies)
    // Without its copies there is no card to check; the copy problem says why.
    if (!entry) continue
    const result = externalEntrySchema.safeParse(entry)
    if (!result.success) {
      const issue = result.error.issues[0]
      const where = issue?.path.length ? `${issue.path.join('.')}: ` : ''
      problems.push(`${trail}: the card cannot be shown (${where}${issue?.message ?? 'invalid'}).`)
    }
  }
  return problems
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * The copies to add: each of one of the images the item's card shows after the change (`entry`),
 * on the site, with a readable size. One already recorded for an image is kept, so the copies
 * returned are only the new ones.
 */
function checkCopies(item: TrailItem, entry: StoredEntry, value: unknown): MediaCopies | string[] {
  if (!isRecord(value)) return ['The copies are not readable.']
  const { media, refused } = remoteMedia(entry)
  if (refused.length > 0)
    return ['An image of this item is at an address the site does not copy from.']
  const recorded = readCopies(item.copies) ?? {}
  const added: MediaCopies = {}
  const problems: string[] = []
  for (const [key, copy] of Object.entries(value)) {
    const image = media.find((m) => m.key === key)
    if (!image) {
      problems.push('A copy is of an image this item does not have.')
      continue
    }
    const readable = readCopies({ [key]: copy })?.[key]
    if (!readable || !isMediaPath(readable.src))
      problems.push(`The copy of ${mediaName(image)} is not an image on the site.`)
    else if (!Object.hasOwn(recorded, key)) added[key] = readable
  }
  return problems.length > 0 ? problems : added
}

/**
 * The YouTube entry as a Short or a video: the payload as that card draws it, the link to where
 * YouTube shows that kind, and a size that card comes in (its default when the one it has is not).
 */
export function entryOfKind(entry: StoredEntry, kind: YouTubeKind): StoredEntry {
  if (entry.source !== 'youtube') return entry
  const payload = withKind(entry.payload, kind)
  const { videoId } = payload as { videoId?: unknown }
  const href =
    typeof videoId === 'string' && VIDEO_ID_PATTERN.test(videoId)
      ? videoUrl(kind, videoId)
      : entry.href
  const next = { ...entry, href, payload }
  return cardSizes(next).includes(entry.size) ? next : { ...next, size: defaultCardSize(next) }
}

/** The entry as the patch leaves it: of its kind, at its size, in its language. */
export function withEntryChanges(entry: StoredEntry, patch: TrailItemPatch): StoredEntry {
  const shaped = patch.kind ? entryOfKind(entry, patch.kind) : entry
  const { lang: current, ...rest } = shaped
  const lang = patch.lang === undefined ? current : patch.lang
  return { ...rest, size: patch.size ?? shaped.size, ...(lang ? { lang } : {}) } as StoredEntry
}

/**
 * The rules for any change to a stored item, shared by the inbox and any later writer. Returns the
 * patch cleaned up (texts trimmed, trails in order) with the item as it would then be stored, or
 * every reason the change is refused. Copies are only ever added. An item that is APPROVED after
 * the change must have every image copied to the site, counting the copies the change adds, and
 * pass the entry schema on every trail it is on, and a photo needs an alt text for every photo on
 * each.
 */
export function checkTrailItemChange(
  item: TrailItem,
  patch: TrailItemPatch,
  now = new Date()
): TrailItemChange {
  const reasons: string[] = []
  const checked: TrailItemPatch = {}
  // Status, trails and language need nothing from the content; size and words do.
  const missing = unreadableContent(item.entry)

  if (patch.status !== undefined) {
    if (!TRAIL_ITEM_STATUSES.includes(patch.status)) reasons.push('Unknown status.')
    else if (patch.status === 'GONE')
      reasons.push('GONE is set when an item is deleted at its source, not by hand.')
    else if (patch.status === 'APPROVED' && item.status === 'GONE')
      reasons.push('This item was deleted at its source; it cannot be approved.')
    else checked.status = patch.status
  }

  if (patch.kind !== undefined) {
    const payload: unknown = item.entry.payload
    if (item.entry.source !== 'youtube') reasons.push('Only a YouTube item is a Short or a video.')
    else if (!YOUTUBE_KINDS.includes(patch.kind))
      reasons.push('A YouTube item is a Short or a video.')
    else if (!isRecord(payload))
      reasons.push(unreadable('its content is missing', 'its kind cannot be changed'))
    else if (payload.kind !== patch.kind) checked.kind = patch.kind
  }
  // The card it is after the change, whose sizes count; one that takes another size takes it.
  const shaped = checked.kind ? entryOfKind(item.entry, checked.kind) : item.entry

  if (patch.size !== undefined) {
    const sizes = cardSizes(shaped)
    if (missing) reasons.push(unreadable(missing, 'its size cannot be changed'))
    else if (!sizes.includes(patch.size))
      reasons.push(`This card does not come in that size; it allows ${sizes.join(', ')}.`)
    else checked.size = patch.size
  } else if (shaped.size !== item.entry.size) checked.size = shaped.size

  if (patch.locales !== undefined) {
    const locales: unknown[] = Array.isArray(patch.locales) ? patch.locales : []
    if (locales.length === 0) reasons.push('Choose at least one trail.')
    else if (!locales.every(isLocale)) reasons.push('Unknown trail.')
    else checked.locales = LOCALES.filter((locale) => locales.includes(locale))
  }

  if (patch.lang !== undefined) {
    const lang = typeof patch.lang === 'string' ? patch.lang.trim() : patch.lang
    if (lang === null || lang === '') checked.lang = null
    else if (typeof lang !== 'string' || lang.length > LANG_MAX || !LANG_TAG.test(lang))
      reasons.push('The language must be a language tag such as "tr" or "en-GB".')
    else checked.lang = lang
  }

  if (patch.captions !== undefined) {
    if (item.entry.source !== 'google-photos') reasons.push('Only photos have captions.')
    else if (missing) reasons.push(unreadable(missing, 'its words cannot be changed'))
    else if (!patch.captions || typeof patch.captions !== 'object')
      reasons.push('The captions are not readable.')
    else {
      const photos = item.entry.payload.photos.length
      const captions: Partial<Record<Locale, PhotoCaptions>> = {}
      for (const [key, value] of Object.entries(patch.captions)) {
        if (value === undefined) continue
        if (!isLocale(key)) {
          reasons.push('Captions for an unknown trail.')
          continue
        }
        const result = checkCaptions(value, photos)
        if (Array.isArray(result))
          reasons.push(...result.map((problem) => `${TRAIL_NAMES[key]}: ${problem}`))
        else captions[key] = result
      }
      checked.captions = captions
    }
  }

  if (patch.copies !== undefined) {
    const result = missing
      ? [unreadable(missing, 'no copy of its images can be recorded')]
      : checkCopies(item, shaped, patch.copies)
    if (Array.isArray(result)) reasons.push(...result)
    else if (Object.keys(result).length > 0) checked.copies = result
  }

  if (reasons.length > 0) return { ok: false, reasons }

  const status = checked.status ?? item.status
  const captions = checked.captions
    ? { ...readableCaptions(item), ...checked.captions }
    : item.captions
  const copies = checked.copies ? { ...checked.copies, ...readCopies(item.copies) } : item.copies
  const next: TrailItem = {
    ...item,
    status,
    locales: checked.locales ?? item.locales,
    entry: withEntryChanges(item.entry, checked),
    ...(captions ? { captions } : {}),
    ...(copies ? { copies } : {}),
    approvedAt:
      status === 'APPROVED' && item.status !== 'APPROVED' ? now.toISOString() : item.approvedAt,
    updatedAt: now.toISOString(),
  }

  if (status === 'APPROVED') reasons.push(...approvalProblems(next))
  return reasons.length > 0 ? { ok: false, reasons } : { ok: true, patch: checked, item: next }
}
