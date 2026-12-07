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
