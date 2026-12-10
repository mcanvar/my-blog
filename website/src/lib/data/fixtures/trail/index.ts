import type { ExternalEntry, StoredEntry } from '../../../trail/entry'
import {
  localizedEntry,
  publicEntry,
  type TrailItem,
  type TrailItemStatus,
} from '../../../trail/item'
import type { Locale, SiteSettings } from '../../../types'
import { blueskyItems } from './bluesky'
import { mapsItems } from './maps'
import { photosItems } from './photos'
import type { FixturePeople, FixtureTrailItem } from './types'
import { youtubeItems } from './youtube'

/** Sample external items for the fixture trail (BLOG_DATA_SOURCE=fixtures), one file per source. */

export * from './types'

/** Every item meant for the trail in `locale`, in any status, as stored (the admin's view). */
export function trailItemsFor(
  items: FixtureTrailItem[],
  locale: Locale
): { status: TrailItemStatus; entry: StoredEntry }[] {
  return items
    .filter((item) => item.locales.includes(locale))
    .map((item) => ({ status: item.status, entry: localizedEntry(item, locale) }))
}

/** Only approved items, and only on the trails they are meant for. */
export function publicTrailEntries(items: FixtureTrailItem[], locale: Locale): ExternalEntry[] {
  return items
    .map((item) => publicEntry(item, locale))
    .filter((entry): entry is ExternalEntry => entry !== null)
}

/** Stored the way a sync would store it, at the time it happened. */
function stored(item: FixtureTrailItem): TrailItem {
  const at = item.entry.occurredAt
  return {
    id: item.entry.id,
    ...item,
    approvedAt: item.status === 'APPROVED' ? at : null,
    syncedAt: at,
    createdAt: at,
    updatedAt: at,
  }
}

export function buildFixtureTrail(
  settings: Pick<SiteSettings, 'authorName' | 'avatarUrl'>
): TrailItem[] {
  const people: FixturePeople = {
    bluesky: {
      name: settings.authorName,
      handle: 'bs.mcanvar.dev',
      url: 'https://bsky.app/profile/bs.mcanvar.dev',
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
  return [
    ...blueskyItems(people),
    ...youtubeItems(people),
    ...photosItems(),
    ...mapsItems(people),
  ].map(stored)
}
