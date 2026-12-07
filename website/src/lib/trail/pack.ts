import type { CardSize } from './entry'

export interface Placement {
  column: number // 1-based
  row: 1 | 2
  size: CardSize
}

export interface PackedChapter {
  columns: number
  placements: Placement[] // placements[i] is for options[i]
}

const FALLBACK: CardSize = '1x2'

export function sizeSpan(size: CardSize): { columns: 1 | 2; rows: 1 | 2 } {
  return { columns: size.startsWith('2') ? 2 : 1, rows: size.endsWith('2') ? 2 : 1 }
}

/*
 * The state is how far the top row ends ahead of the bottom row (the lead: -1, 0, 1 or 2) and how
 * many columns of a gap are still open beside a two-row card (0, 1 or 2; the rows end level then).
 * A one-row card goes to the row that ends further left, the top row when level. A two-row card
 * goes at the end of the row that is further right; if the rows were not level, that leaves a gap
 * in the other row which the very next entries fill with one-row cards, left to right.
 */
interface State {
  lead: number
  gap: number
}

const STATES: State[] = [
  { lead: -1, gap: 0 },
  { lead: 0, gap: 0 },
  { lead: 1, gap: 0 },
  { lead: 2, gap: 0 },
  { lead: 0, gap: 1 },
  { lead: 0, gap: 2 },
]
const slot = ({ lead, gap }: State) => (gap > 0 ? 3 + gap : lead + 1)
const LEVEL = slot({ lead: 0, gap: 0 })

function next(state: State, size: CardSize): State | null {
  const { columns, rows } = sizeSpan(size)
  if (state.gap > 0) {
    return rows === 1 && columns <= state.gap ? { lead: 0, gap: state.gap - columns } : null
  }
  if (rows === 2) return { lead: 0, gap: Math.abs(state.lead) }
  return { lead: state.lead > 0 ? state.lead - columns : state.lead + columns, gap: 0 }
}

/** Twice the index of the size in the entry's options, plus one for a card that fills a gap. */
const cost = (state: State, index: number) => 2 * index + (state.gap > 0 ? 1 : 0)

function withFallback(options: CardSize[]): CardSize[] {
  return options.includes(FALLBACK) ? options : [...options, FALLBACK]
}

/**
 * Places cards on a two-row grid in the given order so that both rows end level with no gap left.
 * The packing with the lowest total cost wins; among equal totals, the one that keeps earlier
 * entries' preferences (the lexicographically smallest cost vector).
 */
export function packChapter(options: CardSize[][]): PackedChapter {
  const lists = options.map(withFallback)
  const n = lists.length

  // best[i][slot]: lowest cost to place entries i.. from that state and end level with no gap.
  const best: number[][] = Array.from({ length: n + 1 }, () => STATES.map(() => Infinity))
  best[n]![LEVEL] = 0
  for (let i = n - 1; i >= 0; i--) {
    for (const state of STATES) {
      let lowest = Infinity
      lists[i]!.forEach((size, k) => {
        const after = next(state, size)
        if (after) lowest = Math.min(lowest, cost(state, k) + best[i + 1]![slot(after)]!)
      })
      best[i]![slot(state)] = lowest
    }
  }

  const placements: Placement[] = []
  const ends = { top: 0, bottom: 0 }
  const gap = { row: 2 as 1 | 2, column: 0 }
  let state: State = { lead: 0, gap: 0 }
  for (let i = 0; i < n; i++) {
    const target = best[i]![slot(state)]!
    const size = lists[i]!.find((option, k) => {
      const after = next(state, option)
      return after !== null && cost(state, k) + best[i + 1]![slot(after)]! === target
    })!
    const { columns, rows } = sizeSpan(size)
    if (state.gap > 0) {
      placements.push({ column: gap.column, row: gap.row, size })
      gap.column += columns
    } else if (rows === 2) {
      const start = Math.max(ends.top, ends.bottom)
      gap.row = ends.top < ends.bottom ? 1 : 2
      gap.column = Math.min(ends.top, ends.bottom) + 1
      placements.push({ column: start + 1, row: 1, size })
      ends.top = ends.bottom = start + columns
    } else if (state.lead > 0) {
      placements.push({ column: ends.bottom + 1, row: 2, size })
      ends.bottom += columns
    } else {
      placements.push({ column: ends.top + 1, row: 1, size })
      ends.top += columns
    }
    state = next(state, size)!
  }

  return { columns: ends.top, placements }
}
