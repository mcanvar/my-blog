import { describe, expect, it } from 'vitest'
import {
  captionLines,
  cropCost,
  gridTemplate,
  imageSizes,
  MOSAIC_BOX,
  MOSAIC_CANDIDATES,
  momentGrids,
  momentTiles,
  tileBoxes,
  type MosaicTemplate,
} from './layout'

const photo = (width: number, height: number) => ({ src: '/media/x.jpg', width, height, alt: '' })
const landscape = photo(1600, 1000)
const portrait = photo(1000, 1500)
const square = photo(1200, 1200)

describe('captionLines', () => {
  it('heads with the title and keeps the place for the date line', () => {
    expect(captionLines({ title: 'Bulut Yaylası', place: 'Çamlıhemşin' })).toEqual({
      heading: 'Bulut Yaylası',
      place: 'Çamlıhemşin',
    })
  })

  it('lets the place take the title’s role, and leaves only the date without either', () => {
    expect(captionLines({ title: null, place: 'Mavigöl' })).toEqual({
      heading: 'Mavigöl',
      place: null,
    })
    expect(captionLines({ title: null, place: null })).toEqual({ heading: null, place: null })
  })
})

describe('momentTiles', () => {
  it('shows up to five tiles; the last one stands for itself and the photos not shown', () => {
    const photos = [landscape, portrait, square, landscape, square]
    expect(momentTiles(photos, 12)).toEqual({ tiles: photos, more: 8 })
    const seven = [...photos, portrait, square]
    expect(momentTiles(seven, 7)).toEqual({ tiles: photos, more: 3 })
  })

  it('adds no "+N" when every photo has its tile', () => {
    expect(momentTiles([landscape, portrait, square, landscape, square], 5).more).toBe(0)
    expect(momentTiles([landscape, portrait], 2)).toEqual({ tiles: [landscape, portrait], more: 0 })
  })

  it('counts photos the payload holds even if the total says fewer', () => {
    const six = [landscape, landscape, landscape, landscape, landscape, landscape]
    expect(momentTiles(six, 3).more).toBe(2)
  })
})

describe('tileBoxes', () => {
  it('splits the box by fr weights and lets spanning areas cover the gaps between tracks', () => {
    const template: MosaicTemplate = { areas: ['a b c', 'a d e'], rows: [1, 1], columns: [2, 1, 1] }
    const boxes = tileBoxes(template, { width: 20.5, height: 10.25 }, 0.25)
    expect(boxes.a).toEqual({ width: 10, height: 10.25 })
    expect(boxes.b).toEqual({ width: 5, height: 5 })
    expect(boxes.e).toEqual({ width: 5, height: 5 })
  })
})

describe('gridTemplate', () => {
  it('writes the CSS grid-template shorthand', () => {
    expect(gridTemplate({ areas: ['a a', 'b c'], rows: [1.5, 1], columns: [1, 1] })).toBe(
      '"a a" 1.5fr "b c" 1fr / 1fr 1fr'
    )
  })
})

describe('mosaic candidates', () => {
  it('give every tile count from two to five one area per tile and fill the grid', () => {
    for (const cell of Object.keys(MOSAIC_CANDIDATES) as (keyof typeof MOSAIC_CANDIDATES)[]) {
      for (const count of [2, 3, 4, 5]) {
        const candidates = MOSAIC_CANDIDATES[cell][count]!
        expect(candidates.length).toBeGreaterThan(0)
        for (const template of candidates) {
          const cells = template.areas.map((line) => line.split(' '))
          expect(new Set(cells.flat())).toEqual(new Set('abcde'.slice(0, count)))
          for (const line of cells) expect(line).toHaveLength(template.columns.length)
          expect(cells).toHaveLength(template.rows.length)
          const boxes = tileBoxes(template, MOSAIC_BOX[cell])
          expect(Object.keys(boxes)).toHaveLength(count)
        }
      }
    }
  })

  it('crops less when the tiles match the photos', () => {
    const top: MosaicTemplate = { areas: ['a', 'b'], rows: [1, 1], columns: [1] }
    const side: MosaicTemplate = { areas: ['a b'], rows: [1], columns: [1, 1] }
    const box = { width: 30, height: 30 }
    expect(cropCost(top, box, [landscape, landscape])).toBeLessThan(
      cropCost(side, box, [landscape, landscape])
    )
    expect(cropCost(side, box, [portrait, portrait])).toBeLessThan(
      cropCost(top, box, [portrait, portrait])
    )
  })
})

describe('momentGrids', () => {
  it('keeps the planned layouts for five tiles in a short wide cell and a tall one', () => {
    const grids = momentGrids([landscape, portrait, square, landscape, square])
    expect(grids['2x1']).toBe('"a b c" 1fr "a d e" 1fr / 1.5fr 1fr 1fr')
    expect(grids['1x2']).toBe('"a a" 1.5fr "b c" 1fr "d e" 1fr / 1fr 1fr')
    expect(grids.phone).toBe(grids['1x2'])
  })

  it('puts a landscape lead on top of a large cell and a portrait one at its side', () => {
    expect(momentGrids([landscape, landscape, landscape, landscape, landscape])['2x2']).toBe(
      '"a a" 1.6fr "b c" 1fr "d e" 1fr / 1fr 1fr'
    )
    expect(momentGrids([portrait, portrait, portrait, portrait, portrait])['2x2']).toBe(
      '"a b" 1fr "a c" 1fr "d e" 1fr / 1fr 1fr'
    )
  })

  it('stacks two photos in tall cells and sets them side by side in a short one', () => {
    const grids = momentGrids([portrait, portrait])
    expect(grids['1x2']).toBe('"a" 1fr "b" 1fr / 1fr')
    expect(grids['2x1']).toBe('"a b" 1fr / 1fr 1fr')
    expect(grids['2x2']).toBe('"a b" 1fr / 1fr 1fr')
    expect(momentGrids([landscape, landscape])['2x2']).toBe('"a" 1fr "b" 1fr / 1fr')
  })

  it('lays four landscapes out as a 2x2 in a short wide cell', () => {
    expect(momentGrids([landscape, landscape, landscape, landscape])['2x1']).toBe(
      '"a b" 1fr "c d" 1fr / 1fr 1fr'
    )
  })
})

describe('imageSizes', () => {
  it('asks for two columns where the image spans them, and a phone width last', () => {
    expect(imageSizes('2x1', 'photo')).toBe(
      '(min-width: 64rem) 39rem, (min-width: 48rem) 35rem, 76vw'
    )
    expect(imageSizes('1x2', 'photo')).toBe(
      '(min-width: 64rem) 19rem, (min-width: 48rem) 17rem, 76vw'
    )
    expect(imageSizes('2x2', 'lead')).toMatch(/39rem/)
    expect(imageSizes('2x1', 'lead')).toMatch(/19rem/)
    expect(imageSizes('1x2', 'tile')).toMatch(/38vw$/)
    expect(imageSizes('2x2', 'tile')).toMatch(/^\(min-width: 64rem\) 19rem/)
  })
})
