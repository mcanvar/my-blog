import type { BlueskyPayload } from '@/lib/trail'

type Facet = BlueskyPayload['facets'][number]

export interface TextSegment {
  text: string
  /** Null for plain text between facets. */
  kind: Facet['kind'] | null
}

/** True when `index` falls between the two halves of a surrogate pair (inside an emoji, say). */
function splitsCharacter(text: string, index: number): boolean {
  if (index <= 0 || index >= text.length) return false
  const before = text.charCodeAt(index - 1)
  const after = text.charCodeAt(index)
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff
}

function fits(text: string, { start, end }: Facet): boolean {
  return (
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    start >= 0 &&
    end > start &&
    end <= text.length &&
    !splitsCharacter(text, start) &&
    !splitsCharacter(text, end)
  )
}

/**
 * Splits a post's text into plain runs and facet runs (links, mentions, hashtags). Offsets are
 * UTF-16 code units, which is how `String.prototype.slice` counts. Facets are taken in order of
 * their start; one that is out of bounds, empty, cuts a character in half or overlaps an earlier
 * one is ignored, so bad data styles less but never loses or garbles text.
 */
export function segmentText(text: string, facets: readonly Facet[]): TextSegment[] {
  const usable = facets.filter((facet) => fits(text, facet)).sort((a, b) => a.start - b.start)
  const segments: TextSegment[] = []
  let cursor = 0
  for (const facet of usable) {
    if (facet.start < cursor) continue
    if (facet.start > cursor) segments.push({ text: text.slice(cursor, facet.start), kind: null })
    segments.push({ text: text.slice(facet.start, facet.end), kind: facet.kind })
    cursor = facet.end
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), kind: null })
  return segments
}
