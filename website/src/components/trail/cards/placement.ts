import type { CSSProperties } from 'react'
import { sizeSpan, type Placement } from '@/lib/trail'

/** Grid position in a packed chapter; a phone's one-card row is a flexbox and ignores it. */
export function placementStyle(placement: Placement): CSSProperties {
  const { columns, rows } = sizeSpan(placement.size)
  return {
    gridColumn: `${placement.column} / span ${columns}`,
    gridRow: `${placement.row} / span ${rows}`,
  }
}
