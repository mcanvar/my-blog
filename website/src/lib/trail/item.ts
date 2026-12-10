import type { Locale } from '../types'
import { withCopies, type MediaCopies } from './copies'
import type { ExternalEntry, StoredEntry, TrailImage } from './entry'

/** `GONE`: deleted at its source (set by a later sync). Only `APPROVED` is ever public. */
export const TRAIL_ITEM_STATUSES = ['PENDING', 'APPROVED', 'HIDDEN', 'GONE'] as const
export type TrailItemStatus = (typeof TRAIL_ITEM_STATUSES)[number]

/** A photo's words for one trail: it shows on both, so it needs them in both languages. */
export interface PhotoCaptions {
  title: string | null
  place: string | null
  /** One per photo, in order. */
  alts: string[]
}

/** An item from a connected source as stored: what the inbox moderates and the trail shows. */
export interface TrailItem {
  /** `${source}:${externalId}`: a re-sync of the same thing updates it. */
  id: string
  status: TrailItemStatus
  /** Trails that show it once approved. */
  locales: Locale[]
  /** As synced: source, occurredAt, href, lang, size, payload; may point at the source's images. */
  entry: StoredEntry
  /** Photos only: the words for each trail. */
  captions?: Partial<Record<Locale, PhotoCaptions>>
  /** The source's images copied to the site so far (see `MediaCopies`). */
  copies?: MediaCopies
  approvedAt: string | null
  syncedAt: string | null
  createdAt: string
  updatedAt: string
}

/*
 * A stored item is only as well-formed as whoever wrote it: an unreadable or half-written row comes
 * back from the repositories too. Nothing here may throw on one, whatever its payload or captions.
 */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * What is missing from a stored entry's content that the trail's code counts or walks, in words
 * for the owner; null when nothing is. Such an item can be hidden, returned to pending or deleted,
 * but never approved or shown.
 */
export function unreadableContent(entry: Pick<StoredEntry, 'source' | 'payload'>): string | null {
  const payload: unknown = entry.payload
  if (!isRecord(payload)) return 'its content is missing'
  switch (entry.source) {
    case 'bluesky':
      return Array.isArray(payload.images) ? null : 'its list of images is missing'
    case 'google-photos':
    case 'google-maps':
      return Array.isArray(payload.photos) ? null : 'its list of photos is missing'
    case 'youtube':
      return null
  }
}

/** A trail's words for a photo item as far as they can be read, or null when there are none. */
export function captionsFor(
  item: Pick<TrailItem, 'captions'>,
  locale: Locale
): PhotoCaptions | null {
  const all: unknown = item.captions
  const words = isRecord(all) ? all[locale] : undefined
  if (!isRecord(words)) return null
  const text = (value: unknown) => (typeof value === 'string' && value ? value : null)
  return {
    title: text(words.title),
    place: text(words.place),
    alts: Array.isArray(words.alts)
      ? words.alts.map((alt) => (typeof alt === 'string' ? alt : ''))
      : [],
  }
}

/** The item's entry as the trail in `locale` shows it: a photo gets that trail's words. */
export function localizedEntry(
  item: Pick<TrailItem, 'entry' | 'captions'>,
  locale: Locale
): StoredEntry {
  const { entry } = item
  const captions = captionsFor(item, locale)
  if (!captions || entry.source !== 'google-photos') return entry
  const payload: unknown = entry.payload
  const photos: unknown = isRecord(payload) ? payload.photos : undefined
  return {
    ...entry,
    lang: locale,
    payload: {
      ...entry.payload,
      title: captions.title,
      place: captions.place,
      photos: (Array.isArray(photos)
        ? photos.map((photo, i) => ({ ...photo, alt: captions.alts[i] ?? '' }))
        : photos) as TrailImage[],
    },
  }
}

/**
 * What a visitor of the trail in `locale` may see of an item, or null: only an APPROVED item meant
 * for that trail whose content can be read, a photo only with that trail's own words, so another
 * trail's never show, and only with every image copied to the site, so a visitor never loads one
 * from the source.
 */
export function publicEntry(
  item: Pick<TrailItem, 'status' | 'locales' | 'entry' | 'captions' | 'copies'>,
  locale: Locale
): ExternalEntry | null {
  if (item.status !== 'APPROVED') return null
  if (!Array.isArray(item.locales) || !item.locales.includes(locale)) return null
  if (unreadableContent(item.entry)) return null
  if (item.entry.source === 'google-photos' && !captionsFor(item, locale)) return null
  return withCopies(localizedEntry(item, locale), item.copies)
}
