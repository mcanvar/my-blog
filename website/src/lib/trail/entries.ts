import { postPath } from '../seo/urls'
import type { PostSummary } from '../types'
import type { ExternalEntry, PostEntry, TrailEntry } from './entry'

export function toPostEntry(post: PostSummary): PostEntry {
  return {
    source: 'post',
    id: post.id,
    occurredAt: post.publishedAt,
    href: postPath(post.locale, post.slug),
    post,
  }
}

export function toPostEntries(posts: PostSummary[]): PostEntry[] {
  return posts.map(toPostEntry)
}

const time = (entry: TrailEntry) => Date.parse(entry.occurredAt)

/**
 * Newest first. Posts keep the order they come in; an external entry goes before a post only when
 * it is strictly newer, so equal times put the post first.
 */
export function mergeTrail(posts: PostEntry[], external: ExternalEntry[]): TrailEntry[] {
  if (external.length === 0) return posts
  const others = [...external].sort((a, b) => time(b) - time(a))
  const merged: TrailEntry[] = []
  let o = 0
  for (const post of posts) {
    while (o < others.length && time(others[o]!) > time(post)) merged.push(others[o++]!)
    merged.push(post)
  }
  while (o < others.length) merged.push(others[o++]!)
  return merged
}
