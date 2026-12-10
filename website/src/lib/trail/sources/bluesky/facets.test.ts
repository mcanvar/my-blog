import { describe, expect, it } from 'vitest'
import { segmentText } from '@/components/trail/cards/bluesky/text'
import { byteFacet } from '../../../../test/bluesky'
import { utf16Facets } from './facets'

const range = (text: string, start: number, end: number, kind = 'tag') => ({
  index: { byteStart: start, byteEnd: end },
  features: [{ $type: `app.bsky.richtext.facet#${kind}` }],
})

describe('utf16Facets', () => {
  it('turns UTF-8 byte offsets into UTF-16 offsets after Turkish letters and emoji', () => {
    const text = 'Çay 🫖 ve köşe: 👨‍👩‍👧 Iğdır’da @deniz.example ile #kaçkar yürüyüşü mcanvar.dev/en'
    const { facets, dropped } = utf16Facets(text, [
      byteFacet(text, '@deniz.example', 'mention'),
      byteFacet(text, '#kaçkar', 'tag'),
      byteFacet(text, 'mcanvar.dev/en', 'link'),
    ])
    expect(dropped).toBe(0)
    expect(facets.map(({ start, end }) => text.slice(start, end))).toEqual([
      '@deniz.example',
      '#kaçkar',
      'mcanvar.dev/en',
    ])
    expect(facets.map((f) => f.kind)).toEqual(['mention', 'tag', 'link'])
    // Byte and UTF-16 offsets differ here, as they do for most real facets.
    const raw = byteFacet(text, '#kaçkar', 'tag') as { index: { byteStart: number } }
    expect(raw.index.byteStart).not.toBe(facets[1]!.start)
    expect(
      segmentText(text, facets)
        .filter((s) => s.kind)
        .map((s) => s.text)
    ).toEqual(['@deniz.example', '#kaçkar', 'mcanvar.dev/en'])
  })

  it('counts a facet at the very start and one that ends the text', () => {
    const text = '#Yarımada #Roadtrip'
    const { facets } = utf16Facets(text, [
      byteFacet(text, '#Yarımada', 'tag'),
      byteFacet(text, '#Roadtrip', 'tag'),
    ])
    expect(facets).toEqual([
      { start: 0, end: 9, kind: 'tag' },
      { start: 10, end: 19, kind: 'tag' },
    ])
  })

  it('drops a facet out of range, empty, inside a character, unknown or overlapping, and keeps the post', () => {
    const text = 'ğ 😀 #tag'
    // Bytes: ğ 0-2, space 2, 😀 3-7, space 7, #tag 8-12.
    const good = range(text, 8, 12)
    const cases = [
      range(text, 8, 13), // past the end
      range(text, -1, 2),
      range(text, 8, 8), // empty
      range(text, 9, 8), // backwards
      range(text, 1, 2), // starts inside ğ
      range(text, 3, 5), // ends inside 😀
      range(text, 8.5, 12),
      {
        index: { byteStart: '8', byteEnd: 12 },
        features: [{ $type: 'app.bsky.richtext.facet#tag' }],
      },
      range(text, 0, 2, 'bold'), // not a kind the card knows
      { index: { byteStart: 0, byteEnd: 2 }, features: [] },
      { features: [{ $type: 'app.bsky.richtext.facet#tag' }] },
      null,
      'facet',
      range(text, 10, 12), // overlaps the good one
    ]
    const { facets, dropped } = utf16Facets(text, [good, ...cases])
    expect(facets).toEqual([{ start: 5, end: 9, kind: 'tag' }])
    expect(text.slice(5, 9)).toBe('#tag')
    expect(dropped).toBe(cases.length)
  })

  it('sorts facets, keeps the first of two that overlap, and keeps at most a hundred', () => {
    const text = '#a #b #c'
    const { facets } = utf16Facets(text, [range(text, 6, 8), range(text, 0, 2), range(text, 1, 5)])
    expect(facets.map((f) => text.slice(f.start, f.end))).toEqual(['#a', '#c'])

    const many = Array.from({ length: 120 }, (_, i) => `#${i}`).join(' ')
    const all = utf16Facets(
      many,
      Array.from({ length: 120 }, (_, i) => byteFacet(many, `#${i}`, 'tag', many.indexOf(`#${i}`)))
    )
    expect(all.facets).toHaveLength(100)
    expect(all.dropped).toBe(20)
  })

  it('takes the first feature the card knows', () => {
    const text = 'hello'
    const facet = {
      index: { byteStart: 0, byteEnd: 5 },
      features: [
        { $type: 'app.bsky.richtext.facet#bold' },
        { $type: 'app.bsky.richtext.facet#link' },
      ],
    }
    expect(utf16Facets(text, [facet]).facets).toEqual([{ start: 0, end: 5, kind: 'link' }])
  })

  it('reads no facets from anything that is not a list', () => {
    for (const raw of [undefined, null, {}, 'x', 3])
      expect(utf16Facets('x', raw)).toEqual({ facets: [], dropped: 0 })
  })
})
