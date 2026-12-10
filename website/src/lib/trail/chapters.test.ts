import { describe, expect, it } from 'vitest'
import {
  buildChapters,
  postTone,
  sizeSpan,
  yearMarkers,
  type ExternalEntry,
  type PostEntry,
} from '.'

function post(id: string, occurredAt: string): PostEntry {
  return {
    source: 'post',
    id,
    occurredAt,
    href: `/${id}`,
    post: {
      id,
      translationKey: id,
      locale: 'tr',
      slug: id,
      title: id,
      description: '',
      tags: [],
      cover: null,
      publishedAt: occurredAt,
      updatedAt: occurredAt,
      readingMinutes: 1,
    },
  }
}

function note(id: string, occurredAt: string): ExternalEntry {
  return {
    source: 'bluesky',
    id: `bluesky:${id}`,
    occurredAt,
    href: `https://bsky.app/profile/a/post/${id}`,
    lang: 'tr',
    size: '1x1',
    payload: {
      author: { name: 'A', handle: 'a', url: 'https://bsky.app/profile/a', avatar: null },
      text: id,
      facets: [],
      images: [],
      external: null,
      quote: null,
      video: null,
      threadMore: 0,
      stats: { replies: 0, reposts: 0, likes: 0 },
    },
  }
}

const day = (n: number) => `2026-09-${String(30 - n).padStart(2, '0')}T10:00:00.000Z`

describe('buildChapters layouts', () => {
  it('keeps the bento for chapters of posts only', () => {
    const chapters = buildChapters(
      Array.from({ length: 7 }, (_, i) => post(`p${i}`, day(i))),
      0
    )
    expect(chapters.map((c) => [c.layout, c.columns, c.items.length])).toEqual([
      ['bento', 0, 5],
      ['bento', 0, 2],
    ])
    expect(chapters.flatMap((c) => c.items.map((i) => i.placement))).toEqual(Array(7).fill(null))
  })

  it('packs a chapter with any external entry, and only that chapter', () => {
    const entries = [
      post('p0', day(0)),
      note('n1', day(1)),
      post('p2', day(2)),
      post('p3', day(3)),
      post('p4', day(4)),
      post('p5', day(5)),
    ]
    const [first, second] = buildChapters(entries, 0)
    expect(first!.layout).toBe('packed')
    expect(second!.layout).toBe('bento')
    const placements = first!.items.map((i) => i.placement!)
    expect(placements.every(Boolean)).toBe(true)
    const cells = placements.reduce((sum, p) => {
      const span = sizeSpan(p.size)
      return sum + span.columns * span.rows
    }, 0)
    expect(cells).toBe(first!.columns * 2)
  })

  it('files entries under the year they happened, with global indexes', () => {
    const entries = [note('n0', '2026-01-02T10:00:00Z'), note('n1', '2025-12-30T10:00:00Z')]
    const chapters = buildChapters(entries, 10)
    expect(chapters.map((c) => [c.year, c.startsYear, c.key])).toEqual([
      [2026, true, '2026-10'],
      [2025, true, '2025-11'],
    ])
    expect(chapters[1]!.items[0]!.index).toBe(11)
  })

  it('never moves earlier chapters when more entries load', () => {
    const entries = Array.from({ length: 12 }, (_, i) =>
      i % 3 === 0 ? note(`n${i}`, day(i)) : post(`p${i}`, day(i))
    )
    const before = buildChapters(entries.slice(0, 10), 0)
    const after = buildChapters(entries, 0)
    expect(after.slice(0, 2)).toEqual(before)
  })
})

describe('postTone', () => {
  it('keeps the bento tones and skips white in packed chapters', () => {
    const posts = Array.from({ length: 5 }, (_, i) => post(`p${i}`, day(i)))
    const [bento] = buildChapters(posts, 0)
    expect(posts.map((_, i) => postTone(bento!, i))).toEqual([1, 2, 3, 4, 5])

    const mixed = [
      post('p0', day(0)),
      note('n1', day(1)),
      post('p2', day(2)),
      post('p3', day(3)),
      post('p4', day(4)),
    ]
    const [packed] = buildChapters(mixed, 0)
    expect([0, 2, 3, 4].map((i) => postTone(packed!, i))).toEqual([1, 2, 5, 4])
  })
})

describe('yearMarkers', () => {
  it('counts every entry and knows years of posts only', () => {
    expect(
      yearMarkers([
        post('a', '2026-05-01T10:00:00Z'),
        note('b', '2026-04-01T10:00:00Z'),
        note('c', '2024-04-01T10:00:00Z'),
        post('d', '2022-04-01T10:00:00Z'),
      ])
    ).toEqual([
      { year: 2026, count: 2, postsOnly: false, firstIndex: 0 },
      { year: 2024, count: 1, postsOnly: false, firstIndex: 2 },
      { year: 2022, count: 1, postsOnly: true, firstIndex: 3 },
    ])
  })
})
