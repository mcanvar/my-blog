/*
 * Invented accounts, blobs and feed items in the shapes of Bluesky's public API, for tests. They
 * point at nothing; texts are made up.
 */

export const OWNER = 'did:plc:testownertestownertest22'
export const OTHER = 'did:plc:testothertestothertest33'

const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567'

/** A made-up blob CID, the same for the same name. */
export function cid(name: string): string {
  let hash = 2166136261
  let out = 'bafkrei'
  for (let i = 0; out.length < 59; i++) {
    hash = Math.imul(hash ^ name.charCodeAt(i % name.length) ^ i, 16777619) >>> 0
    out += BASE32[hash % 32]
  }
  return out
}

const cdn = (preset: string, did: string, name: string) =>
  `https://cdn.bsky.app/img/${preset}/plain/${did}/${cid(name)}`

/** Addresses as the API returns them. */
export const at = {
  avatar: (name: string, did = OWNER) => cdn('avatar', did, name),
  image: (name: string, did = OWNER) => cdn('feed_fullsize', did, name),
  imageThumb: (name: string, did = OWNER) => cdn('feed_thumbnail', did, name),
  thumb: (name: string, did = OWNER) => cdn('feed_thumbnail', did, name),
  still: (name: string, did = OWNER) =>
    `https://video.bsky.app/watch/${encodeURIComponent(did)}/${cid(name)}/thumbnail.jpg`,
  playlist: (name: string, did = OWNER) =>
    `https://video.bsky.app/watch/${encodeURIComponent(did)}/${cid(name)}/playlist.m3u8`,
}

export const postUri = (rkey: string, did = OWNER) => `at://${did}/app.bsky.feed.post/${rkey}`

export function profile(did = OWNER, extra: Record<string, unknown> = {}) {
  return {
    did,
    handle: did === OWNER ? 'owner.example.com' : 'friend.example.org',
    displayName: did === OWNER ? 'Owner Person' : 'A Friend',
    avatar: at.avatar(`avatar-${did}`, did),
    associated: { activitySubscription: { allowSubscriptions: 'followers' } },
    labels: [],
    createdAt: '2024-11-24T01:22:03.745Z',
    ...extra,
  }
}

/** Embeds as the feed's post view holds them. */
export const embed = {
  images: (
    ...images: { name: string; alt?: string; ratio?: [number, number] | null; did?: string }[]
  ) => ({
    $type: 'app.bsky.embed.images#view',
    images: images.map(({ name, alt = '', ratio = [4000, 3000], did = OWNER }) => ({
      thumb: at.imageThumb(name, did),
      fullsize: at.image(name, did),
      alt,
      ...(ratio ? { aspectRatio: { width: ratio[0], height: ratio[1] } } : {}),
    })),
  }),
  external: (fields: { uri: string; title?: string; description?: string; thumb?: string }) => ({
    $type: 'app.bsky.embed.external#view',
    external: { title: '', description: '', ...fields },
  }),
  video: (name: string, extra: Record<string, unknown> = {}) => ({
    $type: 'app.bsky.embed.video#view',
    cid: cid(name),
    playlist: at.playlist(name),
    thumbnail: at.still(name),
    aspectRatio: { width: 1080, height: 1920 },
    ...extra,
  }),
  record: (record: unknown) => ({ $type: 'app.bsky.embed.record#view', record }),
  recordWithMedia: (record: unknown, media: unknown) => ({
    $type: 'app.bsky.embed.recordWithMedia#view',
    record: { record },
    media,
  }),
  quoted: (
    rkey: string,
    fields: {
      did?: string
      text?: string
      createdAt?: string
      author?: Record<string, unknown>
    } = {}
  ) => {
    const did = fields.did ?? OTHER
    return {
      $type: 'app.bsky.embed.record#viewRecord',
      uri: postUri(rkey, did),
      cid: 'bafyreiquoted',
      author: profile(did, fields.author),
      value: {
        $type: 'app.bsky.feed.post',
        createdAt: fields.createdAt ?? '2026-07-19T18:55:23.181Z',
        langs: ['en'],
        text: fields.text ?? 'A quoted thought.',
      },
      labels: [],
      likeCount: 2815,
      embeds: [],
      indexedAt: '2026-07-19T18:55:24.368Z',
    }
  },
  notFound: (rkey: string) => ({
    $type: 'app.bsky.embed.record#viewNotFound',
    uri: postUri(rkey, OTHER),
    notFound: true,
  }),
  blocked: (rkey: string) => ({
    $type: 'app.bsky.embed.record#viewBlocked',
    uri: postUri(rkey, OTHER),
    blocked: true,
    author: { did: OTHER },
  }),
  detached: (rkey: string) => ({
    $type: 'app.bsky.embed.record#viewDetached',
    uri: postUri(rkey, OTHER),
    detached: true,
  }),
  feed: () => ({
    $type: 'app.bsky.feed.defs#generatorView',
    uri: `at://${OTHER}/app.bsky.feed.generator/news`,
    did: OTHER,
    creator: profile(OTHER),
    displayName: 'News',
    indexedAt: '2026-01-01T00:00:00.000Z',
  }),
}

export interface PostOptions {
  rkey: string
  did?: string
  text?: string
  createdAt?: string
  /** null leaves `langs` out. */
  langs?: string[] | null
  facets?: unknown[]
  embed?: unknown
  /** `at://` URIs of the parent and the root. */
  reply?: { parent: string; root: string }
  /** The record's self-labels. */
  selfLabels?: string[]
  /** The view's labels. */
  labels?: { src: string; val: string }[]
  author?: Record<string, unknown>
  counts?: Partial<Record<'replyCount' | 'repostCount' | 'likeCount' | 'quoteCount', number>>
  thread?: { index: number; count: number }
}

/** A feed item with the owner's post, as `getAuthorFeed` returns it. */
export function feedItem(options: PostOptions): Record<string, unknown> {
  const did = options.did ?? OWNER
  const createdAt = options.createdAt ?? '2026-12-03T11:48:45.507Z'
  const record: Record<string, unknown> = {
    $type: 'app.bsky.feed.post',
    createdAt,
    text: options.text ?? 'Bugün tek satır bile yazsam sayılır.',
    ...(options.langs === null ? {} : { langs: options.langs ?? ['tr'] }),
    ...(options.facets ? { facets: options.facets } : {}),
    ...(options.reply
      ? {
          reply: {
            parent: { cid: 'bafyreiparent', uri: options.reply.parent },
            root: { cid: 'bafyreiroot', uri: options.reply.root },
          },
        }
      : {}),
    ...(options.selfLabels
      ? {
          labels: {
            $type: 'com.atproto.label.defs#selfLabels',
            values: options.selfLabels.map((val) => ({ val })),
          },
        }
      : {}),
  }
  return {
    post: {
      uri: postUri(options.rkey, did),
      cid: 'bafyreipost',
      author: profile(did, options.author),
      record,
      ...(options.embed ? { embed: options.embed } : {}),
      bookmarkCount: 0,
      replyCount: 0,
      repostCount: 0,
      likeCount: 0,
      quoteCount: 0,
      ...options.counts,
      indexedAt: createdAt,
      labels: options.labels ?? [],
    },
    ...(options.thread
      ? { opThreadPostIndex: options.thread.index, opThreadPostCount: options.thread.count }
      : {}),
  }
}

/** A repost of someone else's post by the owner. */
export function repost(rkey: string, indexedAt = '2026-12-01T10:00:00.000Z') {
  const item = feedItem({ rkey, did: OTHER })
  return {
    ...item,
    reason: {
      $type: 'app.bsky.feed.defs#reasonRepost',
      by: profile(OWNER),
      uri: `at://${OWNER}/app.bsky.feed.repost/${rkey}`,
      cid: 'bafyreirepost',
      indexedAt,
    },
  }
}

/** A facet over the UTF-8 bytes of `part` in `text`, as Bluesky writes it. */
export function byteFacet(
  text: string,
  part: string,
  type: 'link' | 'mention' | 'tag',
  from = 0
): Record<string, unknown> {
  const start = text.indexOf(part, from)
  if (start < 0) throw new Error(`"${part}" is not in the text`)
  const bytes = (s: string) => new TextEncoder().encode(s).length
  const byteStart = bytes(text.slice(0, start))
  const feature =
    type === 'link'
      ? { $type: 'app.bsky.richtext.facet#link', uri: `https://${part}` }
      : type === 'mention'
        ? { $type: 'app.bsky.richtext.facet#mention', did: OTHER }
        : { $type: 'app.bsky.richtext.facet#tag', tag: part.slice(1) }
  return {
    $type: 'app.bsky.richtext.facet',
    index: { byteStart, byteEnd: byteStart + bytes(part) },
    features: [feature],
  }
}
