import { z } from 'zod'
import { LOCALES, type Locale } from '../../../types'
import type { StoredImage, StoredYouTubePayload, TrailAuthor, YouTubeKind } from '../../entry'
import { LANG_TAG, storedYouTubeEntrySchema, YOUTUBE_DESCRIPTION_MAX } from '../../schemas'
import { defaultCardSize } from '../../sizes'
import { videoUrl } from '../../youtube-links'
import type { Incoming } from '../adapter'
import {
  CHANNEL_ID_PATTERN,
  channelUrl,
  frameUrl,
  isYouTubeMedia,
  thumbnailUrl,
  VIDEO_ID_PATTERN,
  type ThumbnailName,
} from './urls'

/*
 * What the YouTube Data API v3 answers, read, chosen and shaped into incoming items. Only the
 * fields used are read and everything else is tolerated. A video that cannot be read is reported
 * with its reason and skipped; nothing here throws on an answer.
 */

export const youtubeConfigSchema = z.object({
  /** The channel, by id: nothing is resolved by guesswork. */
  channelId: z.string().regex(CHANNEL_ID_PATTERN),
  /** Videos published before this time stay out; null brings in every upload. */
  cutoff: z.iso.datetime({ offset: true }).nullable(),
  /** The trail of a video that names no language the site has. */
  defaultLang: z.enum(LOCALES),
})
export type YouTubeConfig = z.infer<typeof youtubeConfigSchema>

/** Why an upload is not an item. */
export type YouTubeSkip =
  | 'other-channel'
  | 'before-cutoff'
  | 'unavailable' // listed as an upload, but the API returns no video for it (deleted, private)
  | 'not-public' // private or unlisted
  | 'not-ready' // still processing, failed or rejected
  | 'live' // a stream or a premiere that is playing now
  | 'upcoming' // a scheduled stream or premiere
  | 'age-restricted' // contentDetails.contentRating.ytRating
  | 'made-for-kids' // status.madeForKids
  | 'not-embeddable' // status.embeddable: its owner does not let other sites play it

/** What a run could not do as usual, counted by reason; the items themselves came in. */
export type YouTubeNote =
  | 'kind-by-rule' // told Short or video by duration and shape: the Shorts list did not cover it
  | 'shorts-list-unavailable' // the Shorts list did not answer (once per run)
  | 'avatar-unusable' // the channel's avatar is not at an address the site copies from

export type YouTubeIncoming = Incoming<StoredYouTubePayload>

/** The longest a Short can be since 15 October 2024 (60 seconds before). */
export const SHORT_MAX_SECONDS = 180
const TITLE_MAX = 200
const NO_LANGUAGE = new Set(['und', 'zxx', 'mul', 'mis'])

// ---- Answers

const reasonSchema = z.object({ reason: z.string().optional().catch(undefined) }).catch({})
const errorAnswerSchema = z.object({
  error: z.object({
    code: z.number().optional().catch(undefined),
    message: z.string().optional().catch(undefined),
    status: z.string().optional().catch(undefined),
    errors: z.array(reasonSchema).optional().catch(undefined),
    details: z.array(reasonSchema).optional().catch(undefined),
  }),
})

/** What an error answer says: the reasons and the status Google gives, and its message. */
export function readError(answer: unknown): { reasons: string[]; message: string } {
  const parsed = errorAnswerSchema.safeParse(answer)
  if (!parsed.success) return { reasons: [], message: '' }
  const { error } = parsed.data
  const reasons = [...(error.errors ?? []), ...(error.details ?? [])].flatMap((e) =>
    e.reason ? [e.reason] : []
  )
  if (error.status) reasons.push(error.status)
  return { reasons, message: (error.message ?? '').slice(0, 300) }
}

const pageSchema = z.object({
  items: z.array(z.unknown()).optional().default([]),
  nextPageToken: z.string().min(1).optional().catch(undefined),
})

/** A page of a list's items: what each answer holds, and where the next page starts. */
export function readPage(answer: unknown): { items: unknown[]; next: string | null } | null {
  const parsed = pageSchema.safeParse(answer)
  return parsed.success
    ? { items: parsed.data.items, next: parsed.data.nextPageToken ?? null }
    : null
}

const thumbnailSchema = z.object({
  url: z.string(),
  width: z.number().int().min(1).optional().catch(undefined),
  height: z.number().int().min(1).optional().catch(undefined),
})
const thumbnailsSchema = z.record(z.string(), z.unknown()).catch({}).default({})

const channelSchema = z.object({
  id: z.string().regex(CHANNEL_ID_PATTERN),
  snippet: z.object({
    title: z.string().trim().min(1),
    customUrl: z.string().trim().min(1).optional().catch(undefined),
    thumbnails: thumbnailsSchema,
  }),
  contentDetails: z.object({
    relatedPlaylists: z.object({ uploads: z.string().regex(/^UU[A-Za-z0-9_-]{22}$/) }),
  }),
})

export interface Channel {
  author: TrailAuthor
  /** The channel's uploads, newest first. */
  uploads: string
  /** Its Shorts, newest first: a list YouTube keeps but does not document. */
  shorts: string
  /** True when its avatar is not at an address the site copies from (left out). */
  avatarUnusable: boolean
}

/** The configured channel from a `channels.list` answer; null when it is not in it. */
export function readChannel(answer: unknown, channelId: string): Channel | null {
  const channel = firstChannel(answer)
  if (!channel || channel.id !== channelId) return null
  const { id: _id, ...found } = channel
  return found
}

/** The first channel a `channels.list` answer holds, whichever it is; null when it holds none. */
export function firstChannel(answer: unknown): (Channel & { id: string }) | null {
  const page = readPage(answer)
  const raw = page?.items.find((item) => channelSchema.safeParse(item).success)
  if (!raw) return null
  const channel = channelSchema.parse(raw)
  const { title, customUrl, thumbnails } = channel.snippet
  const avatars = ['medium', 'high', 'default'].flatMap((size) => {
    const parsed = thumbnailSchema.safeParse(thumbnails[size])
    return parsed.success ? [parsed.data.url] : []
  })
  const avatar = avatars.find((url) => isYouTubeMedia('avatar', url)) ?? null
  return {
    id: channel.id,
    author: { name: title, handle: customUrl ?? title, url: channelUrl(channel.id), avatar },
    uploads: channel.contentDetails.relatedPlaylists.uploads,
    shorts: `UUSH${channel.id.slice(2)}`,
    avatarUnusable: avatar === null && avatars.length > 0,
  }
}

const listedSchema = z.object({
  contentDetails: z.object({
    videoId: z.string().regex(VIDEO_ID_PATTERN),
    videoPublishedAt: z.string().optional().catch(undefined),
  }),
})

/** An entry of a playlist: the video, and when it was published (absent for a private one). */
export interface Listed {
  videoId: string
  publishedAt: number | null
}

/** The entries of a page of `playlistItems.list` that can be read. */
export function readListed(items: unknown[]): Listed[] {
  return items.flatMap((item) => {
    const parsed = listedSchema.safeParse(item)
    if (!parsed.success) return []
    const { videoId, videoPublishedAt } = parsed.data.contentDetails
    const time = videoPublishedAt ? Date.parse(videoPublishedAt) : Number.NaN
    return [{ videoId, publishedAt: Number.isNaN(time) ? null : time }]
  })
}

/** Google's JSON writes 64-bit numbers as strings. */
const bigCount = z
  .union([z.string().regex(/^\d{1,15}$/), z.number().int().min(0)])
  .transform(Number)
const optionalCount = bigCount.optional().catch(undefined)

const videoSchema = z.object({
  id: z.string().regex(VIDEO_ID_PATTERN),
  snippet: z.object({
    publishedAt: z.string(),
    channelId: z.string(),
    title: z.string(),
    description: z.string().catch('').default(''),
    thumbnails: thumbnailsSchema,
    liveBroadcastContent: z.string().catch('none').default('none'),
    defaultLanguage: z.string().optional().catch(undefined),
    defaultAudioLanguage: z.string().optional().catch(undefined),
  }),
  contentDetails: z.object({
    duration: z.string(),
    contentRating: z
      .object({ ytRating: z.string().optional().catch(undefined) })
      .catch({})
      .default({}),
  }),
  status: z.object({
    uploadStatus: z.string(),
    privacyStatus: z.string(),
    embeddable: z.boolean().optional().catch(undefined),
    madeForKids: z.boolean().optional().catch(undefined),
  }),
  statistics: z
    .object({ viewCount: optionalCount, likeCount: optionalCount })
    .catch({})
    .default({}),
  player: z
    .object({ embedWidth: optionalCount, embedHeight: optionalCount })
    .optional()
    .catch(undefined),
})
export type Video = z.infer<typeof videoSchema>

/** The videos of a `videos.list` answer by id, and those that cannot be read, with why. */
export function readVideos(items: unknown[]): {
  videos: Map<string, Video>
  unreadable: { uri: string | null; reason: string }[]
} {
  const videos = new Map<string, Video>()
  const unreadable: { uri: string | null; reason: string }[] = []
  for (const item of items) {
    const parsed = videoSchema.safeParse(item)
    if (parsed.success) {
      videos.set(parsed.data.id, parsed.data)
      continue
    }
    const id = (item as { id?: unknown } | null)?.id
    const issue = parsed.error.issues[0]
    unreadable.push({
      uri: typeof id === 'string' ? `https://www.youtube.com/watch?v=${id.slice(0, 20)}` : null,
      reason: `The video cannot be read at ${issue?.path.join('.') || '(root)'}: ${issue?.message}`,
    })
  }
  return { videos, unreadable }
}

// ---- Choosing

/** Why `video` is not an item; null when it is one. */
export function skipReason(video: Video, config: YouTubeConfig): YouTubeSkip | null {
  const { snippet, status, contentDetails } = video
  if (snippet.channelId !== config.channelId) return 'other-channel'
  const published = Date.parse(snippet.publishedAt)
  if (config.cutoff && published < Date.parse(config.cutoff)) return 'before-cutoff'
  if (status.privacyStatus !== 'public') return 'not-public'
  if (status.uploadStatus !== 'processed') return 'not-ready'
  if (snippet.liveBroadcastContent === 'live') return 'live'
  if (snippet.liveBroadcastContent === 'upcoming') return 'upcoming'
  if (contentDetails.contentRating.ytRating === 'ytAgeRestricted') return 'age-restricted'
  if (status.madeForKids === true) return 'made-for-kids'
  if (status.embeddable === false) return 'not-embeddable'
  return null
}

// ---- Short or video

const DURATION = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/

/** Seconds in an ISO 8601 duration as YouTube writes them (`PT1M5S`, `P1DT2H`); null if not one. */
export function durationSeconds(value: string): number | null {
  const match = DURATION.exec(value)
  if (!match || value === 'P' || value.endsWith('T')) return null
  const [, d = 0, h = 0, m = 0, s = 0] = match
  return Number(d) * 86_400 + Number(h) * 3600 + Number(m) * 60 + Number(s)
}

/**
 * The rule when YouTube's list of Shorts does not say: a Short is at most three minutes long and
 * not wider than it is high (the shape of YouTube's player for it, when the API gives one).
 */
export function kindByRule(
  seconds: number,
  player: { width?: number; height?: number } | undefined
): YouTubeKind {
  if (seconds > SHORT_MAX_SECONDS) return 'video'
  const { width, height } = player ?? {}
  if (width && height && width > height) return 'video'
  return 'short'
}

/** What the Shorts list read in this run says about the uploads published from `coveredFrom` on. */
export interface ShortsList {
  /** Shorts read from the list. */
  ids: Set<string>
  /** Every Short published after this time is in `ids`; -Infinity when the whole list was read. */
  coveredFrom: number
}

/** Short or video, and whether the list said so (otherwise the rule did). */
export function tellKind(
  video: Video,
  seconds: number,
  shorts: ShortsList | null
): { kind: YouTubeKind; byRule: boolean } {
  if (shorts?.ids.has(video.id)) return { kind: 'short', byRule: false }
  if (shorts && Date.parse(video.snippet.publishedAt) > shorts.coveredFrom)
    return { kind: 'video', byRule: false }
  const player = video.player && {
    width: video.player.embedWidth,
    height: video.player.embedHeight,
  }
  return { kind: kindByRule(seconds, player), byRule: true }
}

// ---- Shaping

/** Thrown while shaping a chosen video; becomes its entry in `unreadable`. */
class Unreadable extends Error {}

/** At most `max` UTF-16 units, cut between characters, with an ellipsis when cut. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text
  let out = ''
  for (const char of text) {
    if (out.length + char.length > max - 1) break
    out += char
  }
  return `${out.trimEnd()}…`
}

const THUMBNAILS: [string, ThumbnailName][] = [
  ['maxres', 'maxresdefault'],
  ['standard', 'sddefault'],
  ['high', 'hqdefault'],
  ['medium', 'mqdefault'],
  ['default', 'default'],
]

/**
 * The largest thumbnail the API names, at YouTube's own address for that size, with the size the
 * API gives. Without one, the 480×360 one every video has, its size unknown until it is copied.
 */
function thumbnailOf(video: Video): StoredImage {
  for (const [key, name] of THUMBNAILS) {
    const parsed = thumbnailSchema.safeParse(video.snippet.thumbnails[key])
    if (!parsed.success) continue
    const { width, height } = parsed.data
    return {
      src: thumbnailUrl(video.id, name),
      alt: '',
      ...(width && height ? { width, height } : {}),
    }
  }
  return { src: thumbnailUrl(video.id, 'hqdefault'), alt: '' }
}

/**
 * The language of the title, as the video names it (its default language, then the language
 * spoken in it), and the trails it goes to: that language's, or the default one when the site
 * has none for it.
 */
export function languages(video: Video, fallback: Locale): { lang?: string; locales: Locale[] } {
  const { defaultLanguage, defaultAudioLanguage } = video.snippet
  const lang = [defaultLanguage, defaultAudioLanguage].find(
    (tag): tag is string => !!tag && LANG_TAG.test(tag) && !NO_LANGUAGE.has(tag)
  )
  const site = lang && LOCALES.find((locale) => locale === lang.split('-')[0])
  return { ...(lang ? { lang } : {}), locales: [site || fallback] }
}

/** The incoming item for a chosen video. */
export function shape(
  video: Video,
  channel: Channel,
  shorts: ShortsList | null,
  config: YouTubeConfig
): { item: YouTubeIncoming; byRule: boolean } {
  const seconds = durationSeconds(video.contentDetails.duration)
  if (!seconds) throw new Unreadable('It has no duration')
  const time = Date.parse(video.snippet.publishedAt)
  if (Number.isNaN(time)) throw new Unreadable('It has no publication time')
  const occurredAt = new Date(time).toISOString()
  const { kind, byRule } = tellKind(video, seconds, shorts)
  const { viewCount = 0, likeCount = 0 } = video.statistics
  const payload: StoredYouTubePayload = {
    videoId: video.id,
    kind,
    title: clip(video.snippet.title.trim(), TITLE_MAX),
    description: clip(video.snippet.description.trim(), YOUTUBE_DESCRIPTION_MAX),
    channel: channel.author,
    thumbnail: thumbnailOf(video),
    frame: kind === 'short' ? { src: frameUrl(video.id), alt: '' } : null,
    durationSeconds: seconds,
    stats: { views: viewCount, likes: likeCount },
  }
  const { lang, locales } = languages(video, config.defaultLang)
  const url = videoUrl(kind, video.id)
  const parsed = storedYouTubeEntrySchema.safeParse({
    source: 'youtube',
    id: `youtube:${video.id}`,
    occurredAt,
    href: url,
    ...(lang ? { lang } : {}),
    size: '2x2',
    payload,
  })
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const where = issue?.path.length ? ` at ${issue.path.join('.')}` : ''
    throw new Unreadable(`The video cannot be read${where}: ${issue?.message ?? 'invalid'}`)
  }
  const entry = parsed.data
  return {
    item: {
      externalId: video.id,
      occurredAt,
      url,
      ...(lang ? { lang } : {}),
      locales,
      size: defaultCardSize(entry),
      payload: entry.payload,
      // A Short or video the list did not say: a sync keeps what is stored for it.
      ...(byRule ? { incomplete: ['kind'] } : {}),
    },
    byRule,
  }
}

/** `shape`, or the reason the video cannot be an item. */
export function shapeOrReason(
  ...args: Parameters<typeof shape>
): ReturnType<typeof shape> | { reason: string } {
  try {
    return shape(...args)
  } catch (error) {
    return {
      reason: error instanceof Unreadable ? error.message : `It could not be shaped: ${error}`,
    }
  }
}
