import type { CardSize } from '@/lib/trail'

/*
 * Image layout as Bluesky draws it: one image fills the media area, two sit side by side, three
 * are one large on the left and two stacked on the right, four are a 2x2 grid. The group reads as
 * one rounded box: outer corners round like the box, inner corners only slightly.
 */

/** Grid template of the media area for 1 to 4 images. */
export function imageGrid(count: number): string {
  if (count >= 3) return 'grid-cols-2 grid-rows-2'
  if (count === 2) return 'grid-cols-2 grid-rows-1'
  return 'grid-cols-1 grid-rows-1'
}

const OUTER = { tl: 'rounded-tl-xl', tr: 'rounded-tr-xl', bl: 'rounded-bl-xl', br: 'rounded-br-xl' }
const INNER = { tl: 'rounded-tl-sm', tr: 'rounded-tr-sm', bl: 'rounded-bl-sm', br: 'rounded-br-sm' }
type Corner = keyof typeof OUTER

/** Which corners of the group each image holds, by count and position. */
const OUTER_CORNERS: Corner[][][] = [
  [],
  [['tl', 'tr', 'bl', 'br']],
  [
    ['tl', 'bl'],
    ['tr', 'br'],
  ],
  [['tl', 'bl'], ['tr'], ['br']],
  [['tl'], ['tr'], ['bl'], ['br']],
]

/** Classes for the image at `index` of `count`: its corner radii, and its span. */
export function imageTile(count: number, index: number): string {
  const outer = OUTER_CORNERS[Math.min(Math.max(count, 1), 4)]![index] ?? []
  const corners = (Object.keys(OUTER) as Corner[]).map((corner) =>
    outer.includes(corner) ? OUTER[corner] : INNER[corner]
  )
  return count === 3 && index === 0 ? `${corners.join(' ')} row-span-2` : corners.join(' ')
}

/**
 * Media width at each breakpoint in rem: a column is at most 19rem from lg and 17rem from md, less
 * the card's padding; `2x1` puts the media in the right half, `2x2` spans both columns.
 */
const MEDIA_WIDTH: Record<CardSize, [lg: number, md: number]> = {
  '1x1': [17.25, 15.25],
  '1x2': [17.25, 15.25],
  '2x1': [18.25, 16.25],
  '2x2': [37.25, 33.25],
}

/**
 * `sizes` for an image in the media area. The packer's size is right from md up; a phone shows
 * one tall cell of about 76vw whatever the size, which the last entry covers.
 */
export function mediaSizes(size: CardSize, count: number): string {
  const share = count > 1 ? 0.5 : 1
  const [lg, md] = MEDIA_WIDTH[size]
  return [
    `(min-width: 64rem) ${Math.ceil(lg * share)}rem`,
    `(min-width: 48rem) ${Math.ceil(md * share)}rem`,
    `${Math.round(70 * share)}vw`,
  ].join(', ')
}
