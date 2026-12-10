/** A video's length as YouTube's badge shows it: `0:45`, `12:34`, `1:02:03`. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** A length in hours, minutes and seconds, leaving out the parts that are zero. */
export function durationParts(
  seconds: number
): { unit: 'hours' | 'minutes' | 'seconds'; count: number }[] {
  const total = Math.max(0, Math.floor(seconds))
  const parts = [
    { unit: 'hours' as const, count: Math.floor(total / 3600) },
    { unit: 'minutes' as const, count: Math.floor((total % 3600) / 60) },
    { unit: 'seconds' as const, count: total % 60 },
  ]
  return parts.filter((part) => part.count > 0)
}

export interface TitlePart {
  text: string
  hashtag: boolean
}

/**
 * `#` and a word of letters, marks, digits or underscores with at least one letter, not glued to a
 * word before it: `#yürüyüş` and `#hiking2026` are hashtags, `C#`, `#2026` and `a#b` are not.
 */
const HASHTAG = /(?<![\p{L}\p{M}\p{N}_])#[\p{M}\p{N}_]*\p{L}[\p{L}\p{M}\p{N}_]*/gu

/** A Short's title cut into plain runs and hashtags, in order; joined they are the title again. */
export function titleParts(title: string): TitlePart[] {
  const parts: TitlePart[] = []
  let last = 0
  for (const match of title.matchAll(HASHTAG)) {
    if (match.index > last) parts.push({ text: title.slice(last, match.index), hashtag: false })
    parts.push({ text: match[0], hashtag: true })
    last = match.index + match[0].length
  }
  if (last < title.length) parts.push({ text: title.slice(last), hashtag: false })
  return parts
}
