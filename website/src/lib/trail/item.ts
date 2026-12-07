import type { Locale } from '../types'
import type { ExternalEntry } from './entry'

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
  /** As synced: source, occurredAt, href, lang, size, payload. */
  entry: ExternalEntry
  /** Photos only: the words for each trail. */
  captions?: Partial<Record<Locale, PhotoCaptions>>
  approvedAt: string | null
  syncedAt: string | null
  createdAt: string
  updatedAt: string
}

/** The item's entry as the trail in `locale` shows it: a photo gets that trail's words. */
export function localizedEntry(
  item: Pick<TrailItem, 'entry' | 'captions'>,
  locale: Locale
): ExternalEntry {
  const captions = item.captions?.[locale]
  if (!captions || item.entry.source !== 'google-photos') return item.entry
  const { entry } = item
  return {
    ...entry,
    lang: locale,
    payload: {
      ...entry.payload,
      title: captions.title,
      place: captions.place,
      photos: entry.payload.photos.map((photo, i) => ({ ...photo, alt: captions.alts[i] ?? '' })),
    },
  }
}

/**
 * What a visitor of the trail in `locale` may see of an item, or null: only an APPROVED item meant
 * for that trail, and a photo only with that trail's own words, so another trail's never show.
 */
export function publicEntry(
  item: Pick<TrailItem, 'status' | 'locales' | 'entry' | 'captions'>,
  locale: Locale
): ExternalEntry | null {
  if (item.status !== 'APPROVED' || !item.locales.includes(locale)) return null
  if (item.entry.source === 'google-photos' && !item.captions?.[locale]) return null
  return localizedEntry(item, locale)
}
