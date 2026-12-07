import { yearOf } from '../format'
import type { TrailEntry } from './entry'
import { packChapter, type Placement } from './pack'
import { cardSizes } from './sizes'

export * from './entry'
export { packChapter, sizeSpan, type PackedChapter, type Placement } from './pack'
export { cardSizes } from './sizes'

export const PAGE_SIZE = 10
export const CHAPTER_SIZE = 5

export interface YearMarker {
  year: number
  count: number
  /** True when every entry of the year is a blog post. */
  postsOnly: boolean
  /** Index of the year's newest entry in the full, newest-first list. */
  firstIndex: number
}

export interface TrailChapter {
  key: string
  year: number
  /** True for the first chapter of a year: render the year stone before it. */
  startsYear: boolean
  /** `bento`: posts only, the fixed five-card templates. `packed`: placed by card size. */
  layout: 'bento' | 'packed'
  /** Grid columns of a packed chapter at `md` and up (0 for bento). */
  columns: number
  items: { entry: TrailEntry; index: number; placement: Placement | null }[]
}

export function yearMarkers(entries: Pick<TrailEntry, 'source' | 'occurredAt'>[]): YearMarker[] {
  const markers: YearMarker[] = []
  entries.forEach((entry, index) => {
    const year = yearOf(entry.occurredAt)
    const isPost = entry.source === 'post'
    const last = markers[markers.length - 1]
    if (last && last.year === year) {
      last.count += 1
      last.postsOnly &&= isPost
    } else markers.push({ year, count: 1, postsOnly: isPost, firstIndex: index })
  })
  return markers
}

/**
 * Groups consecutive entries by year, then into chunks of five. A chunk of posts only keeps the
 * bento templates; any other chunk is packed by card size.
 */
export function buildChapters(entries: TrailEntry[], offset: number): TrailChapter[] {
  const chapters: TrailChapter[] = []
  let current: TrailChapter | null = null
  entries.forEach((entry, i) => {
    const year = yearOf(entry.occurredAt)
    if (!current || current.year !== year || current.items.length === CHAPTER_SIZE) {
      current = {
        key: `${year}-${offset + i}`,
        year,
        startsYear: !current || current.year !== year,
        layout: 'bento',
        columns: 0,
        items: [],
      }
      chapters.push(current)
    }
    current.items.push({ entry, index: offset + i, placement: null })
  })

  for (const chapter of chapters) {
    if (chapter.items.every(({ entry }) => entry.source === 'post')) continue
    const packed = packChapter(chapter.items.map(({ entry }) => cardSizes(entry)))
    chapter.layout = 'packed'
    chapter.columns = packed.columns
    chapter.items.forEach((item, i) => {
      item.placement = packed.placements[i]!
    })
  }
  return chapters
}

/**
 * Packed chapters give their posts these tones in turn and leave tone 3 (white, cream in dark) to
 * the bento, so that next to the platforms' light cards the earthy ones are the writing.
 */
export const PACKED_POST_TONES = [1, 2, 5, 4] as const

/** The tone of the post at `position` in a chapter. */
export function postTone(
  chapter: Pick<TrailChapter, 'layout' | 'items'>,
  position: number
): number {
  if (chapter.layout === 'bento') return (position % 5) + 1
  const before = chapter.items.slice(0, position).filter(({ entry }) => entry.source === 'post')
  return PACKED_POST_TONES[before.length % PACKED_POST_TONES.length]!
}

/** The tall slot of each bento layout (gets the cover image on desktop). */
export function isTallSlot(count: number, position: number): boolean {
  return (
    (count === 5 && position === 2) ||
    (count === 4 && position === 1) ||
    (count === 3 && position === 0) ||
    count === 1
  )
}
