import { formatDate } from '@/lib/format'
import type { ExternalEntry } from '@/lib/trail'
import type { Locale } from '@/lib/types'

type CardLabelKey =
  'bluesky' | 'blueskyVideo' | 'youtube' | 'youtubeVideo' | 'photos' | 'photosUntitled' | 'maps'
/** `useTranslations('Cards.label')` or `getTranslations('Cards.label')`. */
export type CardLabelTranslator = (
  key: CardLabelKey,
  values: Record<string, string | number>
) => string

/**
 * `lang` for interface text (labels, dates, counts) inside a card whose own text is in another
 * language than the page; undefined when they match.
 */
export function interfaceLang(entry: ExternalEntry, locale: Locale): Locale | undefined {
  return entry.lang && entry.lang.split('-')[0] !== locale ? locale : undefined
}

/** The card's heading for screen readers and its link name: what it is, and which one. */
export function cardLabel(entry: ExternalEntry, t: CardLabelTranslator, locale: Locale): string {
  const date = formatDate(entry.occurredAt, locale)
  switch (entry.source) {
    case 'bluesky':
      return t(entry.payload.video ? 'blueskyVideo' : 'bluesky', { date })
    case 'youtube':
      return t(entry.payload.kind === 'video' ? 'youtubeVideo' : 'youtube', {
        title: entry.payload.title,
      })
    case 'google-photos': {
      const { title, place, total } = entry.payload
      const name = title ?? place
      return name
        ? t('photos', { title: name, count: total })
        : t('photosUntitled', { date, count: total })
    }
    case 'google-maps':
      return t('maps', { place: entry.payload.place.name })
  }
}
