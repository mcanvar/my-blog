import { describe, expect, it } from 'vitest'
import type { ExternalEntry, PostEntry } from './entry'
import { mergeTrail } from './entries'

const post = (id: string, occurredAt: string) => ({ source: 'post', id, occurredAt }) as PostEntry
const photo = (id: string, occurredAt: string) =>
  ({ source: 'google-photos', id, occurredAt }) as ExternalEntry

describe('mergeTrail', () => {
  it('puts everything newest first, posts first on equal times', () => {
    const posts = [post('p1', '2026-10-26T09:00:00.000Z'), post('p2', '2026-09-14T08:00:00.000Z')]
    const external = [
      photo('x1', '2026-09-14T11:00:00+03:00'), // same instant as p2
      photo('x2', '2026-11-01T00:00:00Z'),
      photo('x3', '2025-01-01T00:00:00Z'),
      photo('x4', '2026-10-01T00:00:00Z'),
    ]
    expect(mergeTrail(posts, external).map((e) => e.id)).toEqual([
      'x2',
      'p1',
      'x4',
      'p2',
      'x1',
      'x3',
    ])
  })

  it('leaves a trail of posts exactly as it came', () => {
    const posts = [post('b', '2026-01-01T00:00:00.000Z'), post('a', '2026-02-01T00:00:00.000Z')]
    expect(mergeTrail(posts, [])).toBe(posts)
  })
})
