import type { ExternalEntry } from '../../../trail/entry'
import type { Locale, SiteSettings } from '../../../types'
import { blueskyItems } from './bluesky'
import { mapsItems } from './maps'
import { photosItems } from './photos'
import type { FixturePeople, FixtureTrailItem, TrailItemStatus } from './types'
import { youtubeItems } from './youtube'

/** Sample external items for the fixture trail (BLOG_DATA_SOURCE=fixtures), one file per source. */

export * from './types'

/** The item's entry as the trail in `locale` shows it: a photo gets that trail's words. */
export function localizedEntry(item: FixtureTrailItem, locale: Locale): ExternalEntry {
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

/** Every item meant for the trail in `locale`, in any status (the admin's view). */
export function trailItemsFor(
  items: FixtureTrailItem[],
  locale: Locale
): { status: TrailItemStatus; entry: ExternalEntry }[] {
  return items
    .filter((item) => item.locales.includes(locale))
    .map((item) => ({ status: item.status, entry: localizedEntry(item, locale) }))
}

/** Only approved items, and only on the trails they are meant for. */
export function publicTrailEntries(items: FixtureTrailItem[], locale: Locale): ExternalEntry[] {
  return trailItemsFor(items, locale)
    .filter((item) => item.status === 'APPROVED')
    .map((item) => item.entry)
}

export function buildFixtureTrail(
  settings: Pick<SiteSettings, 'authorName' | 'avatarUrl'>
): FixtureTrailItem[] {
  const people: FixturePeople = {
    bluesky: {
      name: settings.authorName,
      handle: 'mcanvar.dev',
      url: 'https://bsky.app/profile/mcanvar.dev',
      avatar: settings.avatarUrl,
    },
    youtube: {
      name: settings.authorName,
      handle: '@mcanvar',
      url: 'https://www.youtube.com/@mcanvar',
      avatar: settings.avatarUrl,
    },
    reviewer: {
      name: settings.authorName,
      avatar: settings.avatarUrl,
      localGuide: true,
      reviewCount: 86,
    },
  }
  return [...blueskyItems(people), ...youtubeItems(people), ...photosItems(), ...mapsItems(people)]
}
