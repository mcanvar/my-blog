import { describe, expect, it } from 'vitest'
import { CARD_SIZES, type CardSize } from './entry'
import { packChapter, sizeSpan, type PackedChapter } from './pack'

const triples = (packed: PackedChapter) => packed.placements.map((p) => [p.column, p.row, p.size])

/** Cells each card covers, failing on overlap; every cell of the grid must be covered once. */
function cells(packed: PackedChapter): Set<string> {
  const covered = new Set<string>()
  for (const { column, row, size } of packed.placements) {
    const span = sizeSpan(size)
    for (let c = column; c < column + span.columns; c++) {
      for (let r = row; r < row + span.rows; r++) {
        const key = `${c}:${r}`
        if (covered.has(key)) throw new Error(`overlap at ${key}`)
        covered.add(key)
      }
    }
  }
  return covered
}

function random(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

function randomOptions(rand: () => number): CardSize[][] {
  const n = 1 + Math.floor(rand() * 7)
  return Array.from({ length: n }, () => {
    const pool = [...CARD_SIZES].sort(() => rand() - 0.5)
    return pool.slice(0, Math.floor(rand() * 4) + (rand() < 0.1 ? 0 : 1))
  })
}

/**
 * Every packing by brute force, written from the rules rather than from the packer: the cost
 * vectors of the valid ones.
 */
function bruteForce(options: CardSize[][]): number[][] {
  const lists = options.map((o) => (o.includes('1x2') ? o : [...o, '1x2' as CardSize]))
  const valid: number[][] = []
  const walk = (i: number, top: number, bottom: number, gap: number, costs: number[]) => {
    if (i === lists.length) {
      if (top === bottom && gap === 0) valid.push(costs)
      return
    }
    lists[i]!.forEach((size, k) => {
      const { columns, rows } = sizeSpan(size)
      if (gap > 0) {
        if (rows === 1 && columns <= gap)
          walk(i + 1, top, bottom, gap - columns, [...costs, 2 * k + 1])
        return
      }
      if (rows === 2) {
        const end = Math.max(top, bottom)
        walk(i + 1, end + columns, end + columns, Math.abs(top - bottom), [...costs, 2 * k])
      } else if (top > bottom) walk(i + 1, top, bottom + columns, 0, [...costs, 2 * k])
      else walk(i + 1, top + columns, bottom, 0, [...costs, 2 * k])
    })
  }
  walk(0, 0, 0, 0, [])
  return valid
}

/** A card that sits left of the two-row card placed before it in the same chapter. */
function isFiller(packed: PackedChapter, i: number): boolean {
  const p = packed.placements[i]!
  return packed.placements
    .slice(0, i)
    .some((q) => sizeSpan(q.size).rows === 2 && q.column > p.column)
}

const sum = (costs: number[]) => costs.reduce((a, b) => a + b, 0)
const lexLess = (a: number[], b: number[]) => {
  const i = a.findIndex((v, j) => v !== b[j])
  return i !== -1 && a[i]! < b[i]!
}

describe('packChapter', () => {
  it('places cards in order without holes', () => {
    const packed = packChapter([['2x1'], ['1x1'], ['1x1'], ['2x2'], ['1x2']])
    expect(packed.columns).toBe(5)
    expect(triples(packed)).toEqual([
      [1, 1, '2x1'],
      [1, 2, '1x1'],
      [2, 2, '1x1'],
      [3, 1, '2x2'],
      [5, 1, '1x2'],
    ])
  })

  it('keeps earlier preferences when two packings cost the same', () => {
    const packed = packChapter([
      ['1x1', '2x1', '1x2'],
      ['1x1', '2x1', '1x2'],
      ['1x1', '2x1', '1x2'],
      ['2x2', '1x2'],
    ])
    expect(triples(packed)).toEqual([
      [1, 1, '1x1'],
      [1, 2, '2x1'],
      [2, 1, '1x1'],
      [3, 1, '2x2'],
    ])
  })

  it('falls back to one tall cell', () => {
    expect(triples(packChapter([['1x1', '2x1']]))).toEqual([[1, 1, '1x2']])
    expect(triples(packChapter([['2x2'], ['1x1', '2x1']]))).toEqual([
      [1, 1, '2x2'],
      [3, 1, '1x2'],
    ])
  })

  it('lets the next entries fill the gap beside a two-row card', () => {
    const packed = packChapter([
      ['1x1', '2x1', '1x2'],
      ['2x2', '1x2'],
      ['2x1', '1x1', '1x2'],
      ['2x1', '1x1', '1x2'],
      ['2x1', '1x2'],
    ])
    expect(packed.columns).toBe(5)
    expect(triples(packed)).toEqual([
      [1, 1, '1x1'],
      [2, 1, '2x2'],
      [1, 2, '1x1'],
      [4, 1, '2x1'],
      [4, 2, '2x1'],
    ])
    expect(triples(packChapter([['2x1'], ['2x2'], ['1x1', '2x1'], ['1x1', '2x1']]))).toEqual([
      [1, 1, '2x1'],
      [3, 1, '2x2'],
      [1, 2, '1x1'],
      [2, 2, '1x1'],
    ])
  })

  it('fills a gap in the top row too', () => {
    expect(triples(packChapter([['1x1'], ['2x1'], ['2x2'], ['1x1']]))).toEqual([
      [1, 1, '1x1'],
      [1, 2, '2x1'],
      [3, 1, '2x2'],
      [2, 1, '1x1'],
    ])
  })

  it('never leaves a gap the next entries cannot fill', () => {
    expect(triples(packChapter([['1x1', '2x1'], ['2x2'], ['2x2']]))).toEqual([
      [1, 1, '1x2'],
      [2, 1, '2x2'],
      [4, 1, '2x2'],
    ])
    expect(triples(packChapter([['1x1'], ['2x2']])).map(([, , size]) => size)).toEqual([
      '1x2',
      '2x2',
    ])
  })

  it('packs nothing into nothing', () => {
    expect(packChapter([])).toEqual({ columns: 0, placements: [] })
  })

  it('always fills the grid, uses allowed sizes and is deterministic', () => {
    const rand = random(7)
    for (let run = 0; run < 2000; run++) {
      const options = randomOptions(rand)
      const packed = packChapter(options)
      expect(packed.placements).toHaveLength(options.length)
      expect(cells(packed).size).toBe(packed.columns * 2)
      packed.placements.forEach((p, i) => {
        expect([...options[i]!, '1x2']).toContain(p.size)
      })
      expect(packChapter(options)).toEqual(packed)
    }
  })

  it('finds the cheapest packing, and among those the lexicographically smallest', () => {
    const rand = random(42)
    for (let run = 0; run < 1000; run++) {
      const options = randomOptions(rand)
      const lists = options.map((o) => (o.includes('1x2') ? o : [...o, '1x2' as CardSize]))
      const packed = packChapter(options)
      const valid = bruteForce(options)
      // The chosen sizes, priced like the brute force: a card placed before its predecessor's
      // column, in the row the gap was left in, filled a gap.
      const chosen = packed.placements.map((p, i) => {
        const filler = i > 0 && isFiller(packed, i)
        return 2 * lists[i]!.indexOf(p.size) + (filler ? 1 : 0)
      })
      expect(valid).toContainEqual(chosen)
      for (const other of valid) {
        expect(sum(chosen)).toBeLessThanOrEqual(sum(other))
        if (sum(other) === sum(chosen)) expect(lexLess(other, chosen)).toBe(false)
      }
    }
  })
})
