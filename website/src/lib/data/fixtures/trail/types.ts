import type { MapsPayload, TrailAuthor } from '../../../trail/entry'
import type { TrailItem } from '../../../trail/item'

/** An item as a fixture file writes it; `buildFixtureTrail` adds the id and the timestamps. */
export type FixtureTrailItem = Pick<
  TrailItem,
  'status' | 'locales' | 'entry' | 'captions' | 'copies'
>

/** The site owner as each platform shows him (name and avatar from the site settings). */
export interface FixturePeople {
  bluesky: TrailAuthor
  youtube: TrailAuthor
  reviewer: MapsPayload['reviewer']
}
