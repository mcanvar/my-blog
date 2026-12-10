import type { BlueskyPayload } from '../../entry'

type Facet = BlueskyPayload['facets'][number]

const KINDS: Record<string, Facet['kind']> = {
  'app.bsky.richtext.facet#link': 'link',
  'app.bsky.richtext.facet#mention': 'mention',
  'app.bsky.richtext.facet#tag': 'tag',
}
const MAX_FACETS = 100

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * For each UTF-8 byte offset of `text` that starts a character (and for its end), the UTF-16
 * offset of the same place; -1 inside a character. Lone surrogates count as the three bytes of
 * the replacement character, as an encoder writes them.
 */
function byteToUtf16(text: string): Int32Array {
  let bytes = 0
  for (const char of text) {
    const code = char.codePointAt(0)!
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
  }
  const map = new Int32Array(bytes + 1).fill(-1)
  let byte = 0
  let unit = 0
  for (const char of text) {
    map[byte] = unit
    const code = char.codePointAt(0)!
    byte += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
    unit += char.length
  }
  map[byte] = unit
  return map
}

/**
 * Bluesky's facets as the card styles them: UTF-8 byte ranges turned into UTF-16 offsets, one
 * kind each (link, mention or hashtag), in order. A facet that is out of range, empty, not on
 * character boundaries, of no known kind or overlapping an earlier one is dropped and counted;
 * the text is never touched.
 */
export function utf16Facets(text: string, raw: unknown): { facets: Facet[]; dropped: number } {
  const list = Array.isArray(raw) ? raw : []
  const map = byteToUtf16(text)
  const read: Facet[] = []
  for (const facet of list) {
    const index = isRecord(facet) && isRecord(facet.index) ? facet.index : null
    const start = index?.byteStart
    const end = index?.byteEnd
    const features = isRecord(facet) && Array.isArray(facet.features) ? facet.features : []
    const kind = features
      .map((feature) => (isRecord(feature) ? KINDS[String(feature.$type)] : undefined))
      .find((k) => k !== undefined)
    if (!Number.isInteger(start) || !Number.isInteger(end) || !kind) continue
    const from = map[start as number] ?? -1
    const to = map[end as number] ?? -1
    if (from < 0 || to <= from) continue
    read.push({ start: from, end: to, kind })
  }
  read.sort((a, b) => a.start - b.start)
  const facets: Facet[] = []
  for (const facet of read) {
    if (facets.length === MAX_FACETS) break
    const previous = facets.at(-1)
    if (previous && facet.start < previous.end) continue
    facets.push(facet)
  }
  return { facets, dropped: list.length - facets.length }
}
