import { z } from 'zod'
import { LOCALES, type Locale } from '../../../types'
import type { StoredBlueskyPayload, StoredImage, TrailAuthor } from '../../entry'
import { LANG_TAG, storedBlueskyEntrySchema } from '../../schemas'
import { defaultCardSize } from '../../sizes'
import type { Incoming } from '../adapter'
import { utf16Facets } from './facets'
import { threadCount } from './threads'
import { DID_PATTERN, isBlueskyMedia, postUrl, profileUrl, type BlueskyMediaKind } from './urls'

/*
 * One page of `app.bsky.feed.getAuthorFeed`, read, chosen and shaped into incoming items. Only the
 * fields used are read and everything else is tolerated. A post that cannot be read is reported
 * with its reason and skipped; nothing here throws on a feed item.
 */

export const blueskyConfigSchema = z.object({
  /** The account, by DID: nothing is resolved by guesswork. */
  did: z.string().regex(DID_PATTERN),
  /** Posts written before this time stay out; null brings in everything the feed has. */
  cutoff: z.iso.datetime({ offset: true }).nullable(),
  /** The trail of a post that names no language the site has. */
  defaultLang: z.enum(LOCALES),
})
export type BlueskyConfig = z.infer<typeof blueskyConfigSchema>

/** Why a feed item is not an item. */
export type BlueskySkip =
  | 'repost' // a repost of anyone's post, or a pin that repeats a post
  | 'other-author'
  | 'before-cutoff'
  | 'reply' // a reply to someone else
  | 'thread' // a post further down the owner's own thread; its first post is the item
  | 'labelled' // the owner marked it with a content label

/** Parts of an item that were left out. */
export type BlueskyNote =
  | 'facet-dropped'
  | 'quote-unavailable' // gone, blocked, detached, or not a post
  | 'quote-signed-in-only' // its author asks not to be shown to people who are signed out

export type BlueskyIncoming = Incoming<StoredBlueskyPayload>

export interface FeedPage {
  /**
   * The owner's posts that become items. A first post whose thread the API does not count has
   * `threadMore` listed as incomplete: counting it takes the whole run (see `pullBluesky`).
   */
  items: BlueskyIncoming[]
  /** The owner's posts further down their own threads, by the first post they follow. */
  continuations: { root: string; rkey: string }[]
  skipped: Partial<Record<BlueskySkip, number>>
  unreadable: { uri: string | null; reason: string }[]
  notes: Partial<Record<BlueskyNote, number>>
  cursor: string | null
  /** True when the page holds something older than the cut-off: no later page is needed. */
  reachedCutoff: boolean
}

/** Shown to signed-in Bluesky users only, at its author's request. */
const SIGNED_IN_ONLY = '!no-unauthenticated'
const ALT_MAX = 1000
const TITLE_MAX = 200
const DESCRIPTION_MAX = 1000

const feedPageSchema = z.object({
  feed: z.array(z.unknown()),
  cursor: z.string().min(1).optional(),
})

const labelSchema = z.object({ src: z.string().optional(), val: z.string() })
const labels = z.array(z.unknown()).optional().catch(undefined)
const profileSchema = z.object({
  did: z.string(),
  handle: z.string(),
  displayName: z.string().optional().catch(undefined),
  avatar: z.string().optional().catch(undefined),
  labels,
})
const ref = z.object({ uri: z.string() })
const recordSchema = z.object({
  text: z.string().default(''),
  createdAt: z.string(),
  langs: z.array(z.string()).optional().catch(undefined),
  facets: z.unknown().optional(),
  reply: z.object({ parent: ref, root: ref }).optional(),
  labels: z.unknown().optional(),
})
const countSchema = z.number().int().min(0).catch(0).default(0)
const postSchema = z.object({
  uri: z.string(),
  author: profileSchema,
  record: recordSchema,
  embed: z.unknown().optional(),
  replyCount: countSchema,
  repostCount: countSchema,
  likeCount: countSchema,
  labels,
})
const itemSchema = z.object({
  post: postSchema,
  reason: z.object({ $type: z.string(), indexedAt: z.string().optional() }).optional(),
  opThreadPostIndex: z.number().int().optional().catch(undefined),
  opThreadPostCount: z.number().int().optional().catch(undefined),
})
type Item = z.infer<typeof itemSchema>
type Profile = z.infer<typeof profileSchema>

const aspectRatio = z
  .object({ width: z.number().int().min(1), height: z.number().int().min(1) })
  .optional()
  .catch(undefined)
const embedSchemas = {
  images: z.object({
    images: z.array(
      z.object({ fullsize: z.string(), alt: z.string().catch('').default(''), aspectRatio })
    ),
  }),
  external: z.object({
    external: z.object({
      uri: z.string(),
      title: z.string().catch('').default(''),
      description: z.string().catch('').default(''),
      thumb: z.string().optional(),
    }),
  }),
  video: z.object({
    thumbnail: z.string().optional(),
    alt: z.string().catch('').default(''),
    aspectRatio,
  }),
  record: z.object({ record: z.unknown() }),
  recordWithMedia: z.object({ record: z.object({ record: z.unknown() }), media: z.unknown() }),
  viewRecord: z.object({
    $type: z.literal('app.bsky.embed.record#viewRecord'),
    uri: z.string(),
    author: profileSchema,
    value: z.object({
      $type: z.literal('app.bsky.feed.post'),
      text: z.string().default(''),
      createdAt: z.string(),
    }),
  }),
}

/** Thrown while shaping a chosen post; becomes its entry in `unreadable`. */
class Unreadable extends Error {}

function parse<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const result = schema.safeParse(value)
  if (result.success) return result.data
  const issue = result.error.issues[0]
  const where = issue?.path.length ? ` at ${issue.path.join('.')}` : ''
  throw new Unreadable(`${what} cannot be read${where}: ${issue?.message ?? 'invalid'}`)
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

/** The ISO time in UTC, or null when it is not a time. */
function isoTime(value: string): string | null {
  const time = Date.parse(value)
  return Number.isNaN(time) ? null : new Date(time).toISOString()
}

const POST_URI =
  /^at:\/\/(did:[a-z]+:[A-Za-z0-9._:%-]+)\/app\.bsky\.feed\.post\/([A-Za-z0-9._~:-]{1,200})$/

/** The DID and record key of a post's `at://` URI. */
function postKey(uri: string): { did: string; rkey: string } | null {
  const match = POST_URI.exec(uri)
  return match ? { did: match[1]!, rkey: match[2]! } : null
}

/** At most `max` UTF-16 units, cut between characters, with an ellipsis when cut. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text
  let out = ''
  for (const char of text) {
    if (out.length + char.length > max - 1) break
    out += char
  }
  return `${out}…`
}

function remote(kind: BlueskyMediaKind, url: string, what: string): string {
  if (!isBlueskyMedia(kind, url))
    throw new Unreadable(`${what} is not at an address the site copies from`)
  return url
}

function person(profile: Profile, what: string): TrailAuthor {
  return {
    name: profile.displayName?.trim() || profile.handle,
    handle: profile.handle,
    url: profileUrl(profile.did),
    avatar:
      profile.avatar === undefined ? null : remote('avatar', profile.avatar, `${what}'s avatar`),
  }
}

const sized = (ratio: { width: number; height: number } | undefined) =>
  ratio ? { width: ratio.width, height: ratio.height } : {}

function labelValues(raw: unknown[] | undefined, src: string): string[] {
  return (raw ?? []).flatMap((label) => {
    const parsed = labelSchema.safeParse(label)
    return parsed.success && parsed.data.src === src ? [parsed.data.val] : []
  })
}

/** True when the owner put a content label on the post, or asked to be shown signed in only. */
function labelledByOwner(item: Item, did: string): boolean {
  const record = item.post.record.labels
  const selfLabels = isRecord(record) && Array.isArray(record.values) ? record.values : []
  return (
    selfLabels.length > 0 ||
    labelValues(item.post.labels, did).length > 0 ||
    labelValues(item.post.author.labels, did).includes(SIGNED_IN_ONLY)
  )
}

/**
 * The language of the text, as the post names it (one the site has a trail for first), and the
 * trails it goes to: those of its languages, or the default one when the site has none of them.
 */
function languages(langs: string[] | undefined, fallback: Locale) {
  const site = (tag: string) => LOCALES.find((locale) => locale === tag.split('-')[0])
  const tags = (langs ?? []).filter((tag) => LANG_TAG.test(tag))
  const locales = LOCALES.filter((locale) => tags.some((tag) => site(tag) === locale))
  const lang = tags.find(site) ?? tags[0]
  return { ...(lang ? { lang } : {}), locales: locales.length > 0 ? locales : [fallback] }
}

type Embedded = Pick<StoredBlueskyPayload, 'images' | 'external' | 'quote' | 'video'>

function media(type: string, view: unknown): Pick<Embedded, 'images' | 'external' | 'video'> {
  switch (type) {
    case 'app.bsky.embed.images#view': {
      const { images } = parse(embedSchemas.images, view, 'The images')
      return {
        images: images.slice(0, 4).map((image, i): StoredImage => ({
          src: remote('image', image.fullsize, `Image ${i + 1}`),
          alt: clip(image.alt, ALT_MAX),
          ...sized(image.aspectRatio),
        })),
        external: null,
        video: null,
      }
    }
    case 'app.bsky.embed.external#view': {
      const { external } = parse(embedSchemas.external, view, 'The link card')
      let url: URL
      try {
        url = new URL(external.uri)
      } catch {
        throw new Unreadable('The link card has no address')
      }
      if (url.protocol !== 'https:') throw new Unreadable('The link card does not link to https')
      return {
        images: [],
        external: {
          url: external.uri,
          domain: url.hostname.replace(/^www\./, ''),
          title: clip(external.title, TITLE_MAX),
          description: clip(external.description, DESCRIPTION_MAX),
          thumb: external.thumb
            ? { src: remote('thumb', external.thumb, "The link card's image"), alt: '' }
            : null,
        },
        video: null,
      }
    }
    case 'app.bsky.embed.video#view': {
      const video = parse(embedSchemas.video, view, 'The video')
      if (!video.thumbnail) throw new Unreadable('The video has no still frame')
      return {
        images: [],
        external: null,
        video: {
          still: {
            src: remote('video-still', video.thumbnail, "The video's still frame"),
            alt: clip(video.alt, ALT_MAX),
            ...sized(video.aspectRatio),
          },
        },
      }
    }
    default:
      throw new Unreadable(`Its embed (${type}) is not one the card shows`)
  }
}

function quoteOf(view: unknown, note: (reason: BlueskyNote) => void): Embedded['quote'] {
  const parsed = embedSchemas.viewRecord.safeParse(view)
  const key = parsed.success ? postKey(parsed.data.uri) : null
  const occurredAt = parsed.success ? isoTime(parsed.data.value.createdAt) : null
  if (!parsed.success || !key || key.did !== parsed.data.author.did || !occurredAt) {
    note('quote-unavailable')
    return null
  }
  const { author, value } = parsed.data
  if (labelValues(author.labels, author.did).includes(SIGNED_IN_ONLY)) {
    note('quote-signed-in-only')
    return null
  }
  return {
    author: person(author, 'The quoted author'),
    text: value.text,
    url: postUrl(author.did, key.rkey),
    occurredAt,
  }
}

function embedded(embed: unknown, note: (reason: BlueskyNote) => void): Embedded {
  const none: Embedded = { images: [], external: null, quote: null, video: null }
  if (embed === undefined || embed === null) return none
  const type = isRecord(embed) && typeof embed.$type === 'string' ? embed.$type : '(none)'
  switch (type) {
    case 'app.bsky.embed.record#view': {
      const { record } = parse(embedSchemas.record, embed, 'The quote')
      return { ...none, quote: quoteOf(record, note) }
    }
    case 'app.bsky.embed.recordWithMedia#view': {
      const { record, media: view } = parse(embedSchemas.recordWithMedia, embed, 'The quote')
      const kind = isRecord(view) && typeof view.$type === 'string' ? view.$type : '(none)'
      return { ...media(kind, view), quote: quoteOf(record.record, note) }
    }
    default:
      return { ...none, ...media(type, embed) }
  }
}

/** The incoming item for a chosen post. */
function shape(
  item: Item,
  key: { did: string; rkey: string },
  occurredAt: string,
  config: BlueskyConfig,
  note: (reason: BlueskyNote) => void
): BlueskyIncoming {
  const { post } = item
  const { record } = post
  const { facets, dropped } = utf16Facets(record.text, record.facets)
  for (let i = 0; i < dropped; i++) note('facet-dropped')
  const api =
    item.opThreadPostCount === undefined
      ? null
      : item.opThreadPostCount - (item.opThreadPostIndex ?? 1)
  const thread = threadCount(api, 0, false)
  const payload: StoredBlueskyPayload = {
    author: person(post.author, 'The author'),
    text: record.text,
    facets,
    ...embedded(post.embed, note),
    threadMore: thread.threadMore,
    stats: { replies: post.replyCount, reposts: post.repostCount, likes: post.likeCount },
  }
  const { lang, locales } = languages(record.langs, config.defaultLang)
  const url = postUrl(key.did, key.rkey)
  const entry = parse(
    storedBlueskyEntrySchema,
    {
      source: 'bluesky',
      id: `bluesky:${key.rkey}`,
      occurredAt,
      href: url,
      ...(lang ? { lang } : {}),
      size: '1x1',
      payload,
    },
    'The post'
  )
  return {
    externalId: key.rkey,
    occurredAt,
    url,
    ...(lang ? { lang } : {}),
    locales,
    size: defaultCardSize(entry),
    payload: entry.payload,
    ...(thread.known ? {} : { incomplete: ['threadMore'] }),
  }
}

/** The time the feed sorts an item by: a post's creation, a repost's. */
function sortTime(item: Item): number {
  const time = item.reason ? item.reason.indexedAt : item.post.record.createdAt
  return time ? Date.parse(time) : Number.NaN
}

/**
 * Reads one page of the author feed: the owner's own posts that are not reposts, replies or
 * labelled, and not older than the cut-off, as incoming items; every other feed item counted by
 * why it was left out. Null when the answer is not a page of a feed at all.
 */
export function readFeedPage(answer: unknown, config: BlueskyConfig): FeedPage | null {
  const parsedPage = feedPageSchema.safeParse(answer)
  if (!parsedPage.success) return null
  const page = parsedPage.data
  const cutoff = config.cutoff ? Date.parse(config.cutoff) : null
  const result: FeedPage = {
    items: [],
    skipped: {},
    unreadable: [],
    notes: {},
    continuations: [],
    cursor: page.cursor ?? null,
    reachedCutoff: false,
  }
  const skip = (reason: BlueskySkip) => {
    result.skipped[reason] = (result.skipped[reason] ?? 0) + 1
  }
  const note = (reason: BlueskyNote) => {
    result.notes[reason] = (result.notes[reason] ?? 0) + 1
  }

  for (const raw of page.feed) {
    const uri =
      isRecord(raw) && isRecord(raw.post) && typeof raw.post.uri === 'string'
        ? raw.post.uri.slice(0, 300)
        : null
    const parsed = itemSchema.safeParse(raw)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      result.unreadable.push({
        uri,
        reason: `The feed item cannot be read at ${issue?.path.join('.') || '(root)'}: ${issue?.message}`,
      })
      continue
    }
    const item = parsed.data
    if (cutoff !== null && sortTime(item) < cutoff) result.reachedCutoff = true
    if (item.reason) {
      skip('repost')
      continue
    }
    const { post } = item
    if (post.author.did !== config.did) {
      skip('other-author')
      continue
    }
    const occurredAt = isoTime(post.record.createdAt)
    const key = postKey(post.uri)
    if (!occurredAt || !key || key.did !== config.did) {
      result.unreadable.push({
        uri,
        reason: occurredAt
          ? 'Its address is not a post of this account'
          : 'It has no creation time',
      })
      continue
    }
    const reply = post.record.reply
    const root = reply ? postKey(reply.root.uri) : null
    const own = !!reply && root?.did === config.did && postKey(reply.parent.uri)?.did === config.did
    if (own) result.continuations.push({ root: root!.rkey, rkey: key.rkey })
    if (cutoff !== null && Date.parse(occurredAt) < cutoff) {
      skip('before-cutoff')
      continue
    }
    if (reply) {
      skip(own ? 'thread' : 'reply')
      continue
    }
    if (labelledByOwner(item, config.did)) {
      skip('labelled')
      continue
    }
    const notes: BlueskyNote[] = []
    try {
      result.items.push(shape(item, key, occurredAt, config, (reason) => notes.push(reason)))
      notes.forEach(note)
    } catch (error) {
      const reason =
        error instanceof Unreadable ? error.message : `It could not be shaped: ${error}`
      result.unreadable.push({ uri, reason })
    }
  }
  return result
}
