import { describe, expect, it } from 'vitest'
import { segmentText, type TextSegment } from './text'

type Facet = Parameters<typeof segmentText>[1][number]

const tag = (start: number, end: number): Facet => ({ start, end, kind: 'tag' })
const joined = (segments: TextSegment[]) => segments.map((segment) => segment.text).join('')

describe('segmentText', () => {
  it('keeps plain text whole', () => {
    expect(segmentText('Hello, trail.', [])).toEqual([{ text: 'Hello, trail.', kind: null }])
    expect(segmentText('', [])).toEqual([])
  })

  it('splits out links, mentions and hashtags in order', () => {
    const text = 'Read mcanvar.dev, ask @deniz.example #journal'
    expect(
      segmentText(text, [
        { start: 5, end: 16, kind: 'link' },
        { start: 22, end: 36, kind: 'mention' },
        { start: 37, end: 45, kind: 'tag' },
      ])
    ).toEqual([
      { text: 'Read ', kind: null },
      { text: 'mcanvar.dev', kind: 'link' },
      { text: ', ask ', kind: null },
      { text: '@deniz.example', kind: 'mention' },
      { text: ' ', kind: null },
      { text: '#journal', kind: 'tag' },
    ])
  })

  it('counts offsets in UTF-16 code units, so facets after emoji land right', () => {
    const text = 'Zirve 🏔️ ve 👨‍👩‍👧 #kaçkar'
    const start = text.indexOf('#kaçkar')
    expect(start).toBeGreaterThan([...text].indexOf('#'))
    expect(segmentText(text, [tag(start, start + 7)])).toEqual([
      { text: 'Zirve 🏔️ ve 👨‍👩‍👧 ', kind: null },
      { text: '#kaçkar', kind: 'tag' },
    ])
  })

  it('ignores ranges that are out of bounds or empty', () => {
    const text = 'short #tag'
    const segments = segmentText(text, [
      tag(-1, 3),
      tag(6, 99),
      tag(4, 4),
      tag(8, 7),
      tag(1.5, 3),
      tag(6, 10),
    ])
    expect(segments).toEqual([
      { text: 'short ', kind: null },
      { text: '#tag', kind: 'tag' },
    ])
  })

  it('ignores a range that overlaps an earlier one', () => {
    const text = '#one #two'
    expect(segmentText(text, [tag(0, 4), tag(2, 9)])).toEqual([
      { text: '#one', kind: 'tag' },
      { text: ' #two', kind: null },
    ])
  })

  it('takes unsorted ranges in order of their start', () => {
    const text = '#one #two'
    expect(segmentText(text, [tag(5, 9), tag(0, 4)])).toEqual([
      { text: '#one', kind: 'tag' },
      { text: ' ', kind: null },
      { text: '#two', kind: 'tag' },
    ])
  })

  it('ignores a range that would cut a character in half', () => {
    const text = 'a😀b'
    expect(segmentText(text, [tag(0, 2)])).toEqual([{ text, kind: null }])
    expect(segmentText(text, [tag(2, 4)])).toEqual([{ text, kind: null }])
    expect(segmentText(text, [tag(1, 3)])).toEqual([
      { text: 'a', kind: null },
      { text: '😀', kind: 'tag' },
      { text: 'b', kind: null },
    ])
  })

  it('never loses or reorders text, whatever the ranges', () => {
    const text = 'Çay 🫖 ve kod, #günlük @deniz.example mcanvar.dev/en 👣🏽 son.'
    let seed = 7
    const random = (max: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31
      return (seed % (max + 6)) - 3
    }
    for (let round = 0; round < 500; round++) {
      const facets = Array.from({ length: (round % 6) + 1 }, () =>
        tag(random(text.length), random(text.length))
      )
      const segments = segmentText(text, facets)
      expect(joined(segments)).toBe(text)
      expect(segments.every((segment) => segment.text.length > 0)).toBe(true)
    }
  })
})
