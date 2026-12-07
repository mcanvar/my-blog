import { describe, expect, it } from 'vitest'
import { imageGrid, imageTile, mediaSizes } from './layout'

const corners = (classes: string) => classes.split(' ').filter((c) => c.startsWith('rounded-'))
const outer = (classes: string) => corners(classes).filter((c) => c.endsWith('-xl'))

describe('imageGrid', () => {
  it('lays out one, two, three and four images as Bluesky does', () => {
    expect(imageGrid(1)).toBe('grid-cols-1 grid-rows-1')
    expect(imageGrid(2)).toBe('grid-cols-2 grid-rows-1')
    expect(imageGrid(3)).toBe('grid-cols-2 grid-rows-2')
    expect(imageGrid(4)).toBe('grid-cols-2 grid-rows-2')
  })
})

describe('imageTile', () => {
  it('gives every tile all four corners, round only where the group is', () => {
    for (const count of [1, 2, 3, 4]) {
      const tiles = Array.from({ length: count }, (_, i) => imageTile(count, i))
      for (const tile of tiles) expect(corners(tile)).toHaveLength(4)
      expect(tiles.flatMap(outer).sort()).toEqual([
        'rounded-bl-xl',
        'rounded-br-xl',
        'rounded-tl-xl',
        'rounded-tr-xl',
      ])
    }
  })

  it('puts the first of three on the left, two rows high', () => {
    expect(imageTile(3, 0)).toContain('row-span-2')
    expect(outer(imageTile(3, 0))).toEqual(['rounded-tl-xl', 'rounded-bl-xl'])
    expect(outer(imageTile(3, 1))).toEqual(['rounded-tr-xl'])
    expect(outer(imageTile(3, 2))).toEqual(['rounded-br-xl'])
    expect(imageTile(4, 0)).not.toContain('row-span-2')
  })
})

describe('mediaSizes', () => {
  it('asks for one column, half of two, or both, and the phone width last', () => {
    expect(mediaSizes('1x2', 1)).toBe('(min-width: 64rem) 18rem, (min-width: 48rem) 16rem, 70vw')
    expect(mediaSizes('2x1', 1)).toBe('(min-width: 64rem) 19rem, (min-width: 48rem) 17rem, 70vw')
    expect(mediaSizes('2x2', 1)).toBe('(min-width: 64rem) 38rem, (min-width: 48rem) 34rem, 70vw')
  })

  it('halves the width when images share the row', () => {
    expect(mediaSizes('1x2', 2)).toBe('(min-width: 64rem) 9rem, (min-width: 48rem) 8rem, 35vw')
    expect(mediaSizes('2x2', 4)).toBe('(min-width: 64rem) 19rem, (min-width: 48rem) 17rem, 35vw')
  })
})
