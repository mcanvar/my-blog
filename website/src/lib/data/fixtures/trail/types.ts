import type { ExternalEntry, MapsPayload, TrailAuthor } from '../../../trail/entry'
import type { Locale } from '../../../types'

export const TRAIL_ITEM_STATUSES = ['PENDING', 'APPROVED', 'HIDDEN'] as const
export type TrailItemStatus = (typeof TRAIL_ITEM_STATUSES)[number]

/** A photo's words for one trail: it shows on both, so it needs them in both languages. */
export interface PhotoCaptions {
  title: string | null
  place: string | null
  /** One per photo, in order. */
  alts: string[]
}

export interface FixtureTrailItem {
  status: TrailItemStatus
  /** Trails that show it. */
  locales: Locale[]
  entry: ExternalEntry
  /** Photos only: the texts for each trail; the entry gets them, and `lang`, per trail. */
  captions?: Partial<Record<Locale, PhotoCaptions>>
}

/** The site owner as each platform shows him (name and avatar from the site settings). */
export interface FixturePeople {
  bluesky: TrailAuthor
  youtube: TrailAuthor
  reviewer: MapsPayload['reviewer']
}
