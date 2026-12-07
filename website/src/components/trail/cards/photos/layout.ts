import type { CardSize, PhotosPayload, TrailImage } from '@/lib/trail'

/** The most photos a moment card shows; the viewer pages through all of them. */
export const MAX_TILES = 5

const ONE_COLUMN = '(min-width: 64rem) 19rem, (min-width: 48rem) 17rem, 76vw'
const TWO_COLUMNS = '(min-width: 64rem) 39rem, (min-width: 48rem) 35rem, 76vw'
const HALF_COLUMN = '(min-width: 64rem) 10rem, (min-width: 48rem) 9rem, 38vw'
const LARGE_TILE = '(min-width: 64rem) 19rem, (min-width: 48rem) 17rem, 38vw'

/**
 * `sizes` for an image of the card: the whole photo of a single, or a moment's lead or smaller
 * tile. The phone width comes last, so a phone gets it whatever size the packer chose.
 */
export function imageSizes(size: CardSize, role: 'photo' | 'lead' | 'tile'): string {
  const wide = size === '2x1' || size === '2x2'
  if (role === 'photo') return wide ? TWO_COLUMNS : ONE_COLUMN
  if (role === 'lead') return size === '2x2' ? TWO_COLUMNS : ONE_COLUMN
  return size === '2x2' ? LARGE_TILE : HALF_COLUMN
}

/** What a single photo's caption shows: with no title the place takes its role. */
export function captionLines({ title, place }: Pick<PhotosPayload, 'title' | 'place'>): {
  heading: string | null
  place: string | null
} {
  return title ? { heading: title, place } : { heading: place, place: null }
}

/**
 * The tiles of a moment, and how many photos the last one stands for besides itself ("+N" over a
 * dimmed tile). The total counts the whole moment, which can be more than the payload holds.
 */
export function momentTiles(
  photos: TrailImage[],
  total: number
): { tiles: TrailImage[]; more: number } {
  const tiles = photos.slice(0, MAX_TILES)
  const hidden = Math.max(total, photos.length) - tiles.length
  return { tiles, more: hidden > 0 ? hidden + 1 : 0 }
}

/** A grid of named areas, one letter per tile in order, with `fr` weights for its tracks. */
export interface MosaicTemplate {
  areas: string[]
  rows: number[]
  columns: number[]
}

export const TILE_AREAS = ['a', 'b', 'c', 'd', 'e'] as const

/** The cells a moment card takes; phone is the one tall cell below `md`. */
export type MosaicCell = 'phone' | '1x2' | '2x1' | '2x2'

const t = (areas: string[], rows: number[], columns: number[]): MosaicTemplate => ({
  areas,
  rows,
  columns,
})

const TALL: Record<number, MosaicTemplate[]> = {
  2: [t(['a', 'b'], [1, 1], [1])],
  3: [t(['a a', 'b c'], [1.5, 1], [1, 1])],
  4: [t(['a a', 'b c', 'd d'], [1.5, 1, 1], [1, 1]), t(['a a a', 'b c d'], [2, 1], [1, 1, 1])],
  5: [t(['a a', 'b c', 'd e'], [1.5, 1, 1], [1, 1])],
}

const WIDE: Record<number, MosaicTemplate[]> = {
  2: [t(['a b'], [1], [1, 1])],
  3: [t(['a b', 'a c'], [1, 1], [1.6, 1])],
  4: [t(['a b d', 'a c d'], [1, 1], [1.5, 1, 1]), t(['a b', 'c d'], [1, 1], [1, 1])],
  5: [t(['a b c', 'a d e'], [1, 1], [1.5, 1, 1])],
}

const LARGE: Record<number, MosaicTemplate[]> = {
  2: [t(['a', 'b'], [1, 1], [1]), t(['a b'], [1], [1, 1])],
  3: [t(['a a', 'b c'], [1.5, 1], [1, 1]), t(['a b', 'a c'], [1, 1], [1.5, 1])],
  4: [
    t(['a b', 'c d'], [1, 1], [1, 1]),
    t(['a a a', 'b c d'], [2, 1], [1, 1, 1]),
    t(['a b', 'a c', 'a d'], [1, 1, 1], [1.5, 1]),
  ],
  5: [
    t(['a a', 'b c', 'd e'], [1.6, 1, 1], [1, 1]),
    t(['a b', 'a c', 'd e'], [1, 1, 1], [1, 1]),
    t(['a b c', 'a d e'], [1, 1], [1.5, 1, 1]),
  ],
}

/** Candidate grids per cell and tile count; the first is the default when shapes do not decide. */
export const MOSAIC_CANDIDATES: Record<MosaicCell, Record<number, MosaicTemplate[]>> = {
  phone: TALL,
  '1x2': TALL,
  '2x1': WIDE,
  '2x2': LARGE,
}

/** The mosaic's box in a typical cell, in rem: what is left after padding and the header. */
export const MOSAIC_BOX: Record<MosaicCell, { width: number; height: number }> = {
  phone: { width: 20.5, height: 31.6 },
  '1x2': { width: 14.5, height: 36.6 },
  '2x1': { width: 31.5, height: 16.6 },
  '2x2': { width: 31.5, height: 37.6 },
}

export const MOSAIC_GAP = 0.25

function tracks(weights: number[], length: number, gap: number): number[] {
  const free = length - gap * (weights.length - 1)
  const sum = weights.reduce((a, b) => a + b, 0)
  return weights.map((weight) => (free * weight) / sum)
}

/** Width and height of each named area of a template laid out in `box`. */
export function tileBoxes(
  template: MosaicTemplate,
  box: { width: number; height: number },
  gap = MOSAIC_GAP
): Record<string, { width: number; height: number }> {
  const rows = tracks(template.rows, box.height, gap)
  const columns = tracks(template.columns, box.width, gap)
  const spans: Record<string, { rows: Set<number>; columns: Set<number> }> = {}
  template.areas.forEach((line, r) => {
    line.split(' ').forEach((name, c) => {
      const span = (spans[name] ??= { rows: new Set(), columns: new Set() })
      span.rows.add(r)
      span.columns.add(c)
    })
  })
  const size = (set: Set<number>, sizes: number[]) =>
    [...set].reduce((sum, i) => sum + sizes[i]!, 0) + gap * (set.size - 1)
  return Object.fromEntries(
    Object.entries(spans).map(([name, span]) => [
      name,
      { width: size(span.columns, columns), height: size(span.rows, rows) },
    ])
  )
}

/** How far a template crops its photos: area-weighted distance between tile and photo shapes. */
export function cropCost(
  template: MosaicTemplate,
  box: { width: number; height: number },
  photos: { width: number; height: number }[]
): number {
  const boxes = tileBoxes(template, box)
  return photos.reduce((cost, photo, i) => {
    const tile = boxes[TILE_AREAS[i]!]
    if (!tile) return cost
    const crop = Math.abs(Math.log(tile.width / tile.height / (photo.width / photo.height)))
    return cost + crop * tile.width * tile.height
  }, 0)
}

/** CSS `grid-template` for a template: `"a a" 1.5fr "b c" 1fr / 1fr 1fr`. */
export function gridTemplate(template: MosaicTemplate): string {
  const rows = template.areas.map((line, i) => `"${line}" ${template.rows[i]}fr`).join(' ')
  return `${rows} / ${template.columns.map((weight) => `${weight}fr`).join(' ')}`
}

/** The grid that crops a moment's tiles least, per cell. */
export function momentGrids(
  tiles: { width: number; height: number }[]
): Record<MosaicCell, string> {
  const count = Math.min(Math.max(tiles.length, 2), MAX_TILES)
  const pick = (cell: MosaicCell) => {
    const candidates = MOSAIC_CANDIDATES[cell][count]!
    let best = candidates[0]!
    let bestCost = cropCost(best, MOSAIC_BOX[cell], tiles)
    for (const candidate of candidates.slice(1)) {
      const cost = cropCost(candidate, MOSAIC_BOX[cell], tiles)
      if (cost < bestCost - 1e-9) {
        best = candidate
        bestCost = cost
      }
    }
    return gridTemplate(best)
  }
  return { phone: pick('phone'), '1x2': pick('1x2'), '2x1': pick('2x1'), '2x2': pick('2x2') }
}
