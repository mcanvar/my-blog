import type { StoredYouTubePayload } from '../../entry'
import type { PullContext, PullError, PullErrorKind, PullLimits, PullResult } from '../adapter'
import {
  readChannel,
  readError,
  readListed,
  readPage,
  readVideos,
  shapeOrReason,
  skipReason,
  type Listed,
  type ShortsList,
  type Video,
  type YouTubeConfig,
  type YouTubeNote,
  type YouTubeSkip,
} from './videos'

export const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3'
const PAGE_SIZE = 50

export interface YouTubeLimits extends PullLimits {
  /** Pages of the Shorts list per run; what it does not reach is told by the rule. */
  shortsPages: number
  /**
   * When the run stops asking, in milliseconds since the epoch: no request outlasts it, and a run
   * that gets there ends as at its page limit, with the cursor to continue from.
   */
  deadline?: number
}

/** A request with less time than this before the deadline is not made. */
const LEAST_TIME_MS = 1_000

export const DEFAULT_PULL_LIMITS: YouTubeLimits = {
  pages: 4,
  shortsPages: 10,
  timeoutMs: 15_000,
  pauseMs: 300,
}

export type YouTubePull = PullResult<StoredYouTubePayload, YouTubeSkip, YouTubeNote> & {
  /** Quota units the run spent: one per request, whatever it asked for. */
  quota: number
}

export interface YouTubePullContext extends Omit<PullContext<YouTubeConfig>, 'limits'> {
  limits?: Partial<YouTubeLimits>
}

/*
 * A run costs one quota unit per request: `channels.list` once, then per page of 50 uploads one
 * `playlistItems.list` and one `videos.list` (none when the whole page is older than the
 * cut-off), and one `playlistItems.list` per page of the Shorts list it reads. A run that finds
 * fewer than 50 uploads since the cut-off costs 4 units: 96 a day hourly, of the 10,000 a
 * project gets. The most a run with the default limits can cost is 1 + 2 × 4 + 10 = 19.
 */

type YouTubePullErrorKind = Exclude<PullErrorKind, 'actor-not-found'>

const MESSAGES: Record<YouTubePullErrorKind, string> = {
  'bad-key':
    'YouTube did not accept the API key. Check the YOUTUBE_API_KEY secret, and that the key may call the YouTube Data API v3 from the server.',
  quota:
    'The YouTube API key has used up its quota for today. Runs work again after midnight Pacific Time.',
  'channel-not-found':
    'YouTube has no channel with this id, or no uploads for it. Check the channel id in the source’s settings.',
  'bad-request': 'YouTube refused the request',
  'bad-cursor':
    'YouTube could not continue from where the last run stopped. The next run starts again from the newest video.',
  'rate-limited': 'YouTube asked to slow down. The next run tries again.',
  server: 'YouTube had a problem answering. The next run tries again.',
  timeout: 'YouTube did not answer in time. The next run tries again.',
  network: 'YouTube could not be reached. The next run tries again.',
  'bad-answer': 'YouTube’s answer was not what the API documents. The next run tries again.',
}

function failure(kind: YouTubePullErrorKind, status: number | null, detail?: string): PullError {
  return { kind, status, message: detail ? `${MESSAGES[kind]}: ${detail}` : MESSAGES[kind] }
}

const KEY_REASONS = new Set([
  'keyInvalid',
  'keyExpired',
  'accessNotConfigured',
  'ipRefererBlocked',
  'API_KEY_INVALID',
  'API_KEY_SERVICE_BLOCKED',
  'API_KEY_HTTP_REFERRER_BLOCKED',
  'API_KEY_IP_ADDRESS_BLOCKED',
  'SERVICE_DISABLED',
])
const QUOTA_REASONS = new Set(['quotaExceeded', 'dailyLimitExceeded'])
const RATE_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded', 'RESOURCE_EXHAUSTED'])

/** What went wrong, from an answer that is not a success. */
export function answerError(
  status: number,
  answer: unknown,
  what: 'channel' | 'uploads' | 'shorts' | 'videos',
  key: string
): PullError {
  const { reasons, message } = readError(answer)
  const has = (set: Set<string>) => reasons.some((reason) => set.has(reason))
  if (has(QUOTA_REASONS)) return failure('quota', status)
  if (status === 429 || has(RATE_REASONS)) return failure('rate-limited', status)
  if (reasons.includes('invalidPageToken')) return failure('bad-cursor', status)
  if (has(KEY_REASONS) || /api key/i.test(message)) return failure('bad-key', status)
  if (status === 404 && (what === 'channel' || what === 'uploads'))
    return failure('channel-not-found', status)
  if (status >= 500) return failure('server', status)
  // Google's words for the owner, never the key (it travels in a header, but be sure).
  const detail = key ? message.split(key).join('[key]') : message
  return failure('bad-request', status, detail || reasons[0] || `HTTP ${status}`)
}

const pause = (ms: number) =>
  ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve()

type Answer =
  | { ok: true; answer: unknown }
  | { ok: false; error: PullError; status: number | null }
  | { ok: false; late: true }

/** Not asked, or cut off: the run's deadline came first. */
const LATE = { ok: false, late: true } as const

/**
 * Pulls the channel's public uploads newest first, one request at a time: the channel, then its
 * uploads a page at a time with their videos, down to the cut-off, the end or the page limit;
 * then as much of its Shorts list as tells those uploads apart. A run that hits the page limit
 * returns the cursor to continue from; a run that fails returns what it read before, the error,
 * and the cursor to try again from (none after a cursor YouTube could not continue from).
 *
 * The API key goes in a header and nowhere else: not in an address, an error or an item.
 */
export async function pullYouTube({
  config,
  cursor: start,
  fetch,
  secret,
  limits,
}: YouTubePullContext): Promise<YouTubePull> {
  const {
    pages: maxPages,
    shortsPages,
    timeoutMs,
    pauseMs,
    deadline,
  } = {
    ...DEFAULT_PULL_LIMITS,
    ...limits,
  }
  const key = secret ?? ''
  const result: YouTubePull = {
    items: [],
    skipped: {},
    unreadable: [],
    notes: {},
    cursor: start,
    pages: 0,
    error: null,
    quota: 0,
  }
  const skip = (reason: YouTubeSkip, n = 1) => {
    if (n > 0) result.skipped[reason] = (result.skipped[reason] ?? 0) + n
  }
  const note = (reason: YouTubeNote) => {
    result.notes[reason] = (result.notes[reason] ?? 0) + 1
  }
  if (!key) return { ...result, error: failure('bad-key', null, 'there is none') }

  let requests = 0
  async function ask(
    resource: 'channels' | 'playlistItems' | 'videos',
    params: Record<string, string>,
    what: 'channel' | 'uploads' | 'shorts' | 'videos'
  ): Promise<Answer> {
    if (requests > 0) await pause(pauseMs)
    const left = deadline === undefined ? Number.POSITIVE_INFINITY : deadline - Date.now()
    if (left < LEAST_TIME_MS) return LATE
    const timeout = Math.min(timeoutMs, left)
    requests += 1
    result.quota += 1
    const url = `${YOUTUBE_API}/${resource}?${new URLSearchParams(params)}`
    let status: number
    let answer: unknown
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/json', 'x-goog-api-key': key },
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
      })
      status = response.status
      const text = await response.text()
      try {
        answer = JSON.parse(text)
      } catch {
        answer = undefined
      }
    } catch (error) {
      const name = error instanceof Error ? error.name : ''
      const kind = name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network'
      if (kind === 'timeout' && timeout < timeoutMs) return LATE
      return { ok: false, error: failure(kind, null), status: null }
    }
    if (status !== 200) return { ok: false, error: answerError(status, answer, what, key), status }
    return { ok: true, answer }
  }

  // ---- The channel
  const asked = await ask(
    'channels',
    { part: 'snippet,contentDetails', id: config.channelId, maxResults: '1' },
    'channel'
  )
  if ('late' in asked) return result
  if (!asked.ok) return { ...result, error: asked.error }
  if (!readPage(asked.answer)) return { ...result, error: failure('bad-answer', 200) }
  const channel = readChannel(asked.answer, config.channelId)
  if (!channel) return { ...result, error: failure('channel-not-found', 200) }
  if (channel.avatarUnusable) note('avatar-unusable')

  // ---- Its uploads, with their videos
  const cutoff = config.cutoff ? Date.parse(config.cutoff) : null
  const seen = new Set<string>()
  const chosen: Video[] = []
  let cursor = start
  let error: PullError | null = null
  let next: string | null = start

  while (result.pages < maxPages) {
    const params: Record<string, string> = {
      part: 'contentDetails',
      playlistId: channel.uploads,
      maxResults: `${PAGE_SIZE}`,
    }
    if (cursor) params.pageToken = cursor
    const listed = await ask('playlistItems', params, 'uploads')
    if ('late' in listed) {
      // Out of time: the next run continues here, or, before the newest page, starts again.
      if (cursor === null) error = failure('timeout', null)
      next = cursor
      break
    }
    const page = listed.ok ? readPage(listed.answer) : null
    if (!page) {
      error = listed.ok ? failure('bad-answer', 200) : listed.error
      next = error.kind === 'bad-cursor' ? null : cursor
      break
    }
    const entries = readListed(page.items).filter((entry) => !seen.has(entry.videoId))
    const old = (entry: Listed) =>
      cutoff !== null && entry.publishedAt !== null && entry.publishedAt < cutoff
    const wanted = entries.filter((entry) => !old(entry))

    if (wanted.length > 0) {
      const answered = await ask(
        'videos',
        {
          part: 'snippet,contentDetails,status,statistics,player',
          id: wanted.map((entry) => entry.videoId).join(','),
          maxWidth: '1000',
          maxHeight: '1000',
          maxResults: `${PAGE_SIZE}`,
        },
        'videos'
      )
      if ('late' in answered) {
        if (cursor === null) error = failure('timeout', null)
        next = cursor
        break
      }
      const read = answered.ok ? readPage(answered.answer) : null
      if (!read) {
        // The page is read again by the next run.
        error = answered.ok ? failure('bad-answer', 200) : answered.error
        next = cursor
        break
      }
      const { videos, unreadable } = readVideos(read.items)
      result.unreadable.push(...unreadable)
      for (const entry of wanted) {
        const video = videos.get(entry.videoId)
        if (!video) {
          if (!unreadable.some((u) => u.uri?.endsWith(`=${entry.videoId}`))) skip('unavailable')
          continue
        }
        const reason = skipReason(video, config)
        if (reason) skip(reason)
        else chosen.push(video)
      }
    }
    result.pages += 1
    for (const entry of entries) seen.add(entry.videoId)
    skip('before-cutoff', entries.length - wanted.length)

    if (wanted.length < entries.length || !page.next) {
      next = null
      break
    }
    cursor = page.next
    next = cursor
  }

  // ---- Its Shorts list, as far back as the chosen uploads go
  let shorts: ShortsList | null = null
  if (chosen.length > 0 && !(error && isRunError(error))) {
    const oldest = Math.min(...chosen.map((video) => Date.parse(video.snippet.publishedAt)))
    const list: ShortsList = { ids: new Set(), coveredFrom: Number.POSITIVE_INFINITY }
    let token: string | null = null
    for (let read = 0; read < shortsPages; read++) {
      const params: Record<string, string> = {
        part: 'contentDetails',
        playlistId: channel.shorts,
        maxResults: `${PAGE_SIZE}`,
      }
      if (token) params.pageToken = token
      const answered = await ask('playlistItems', params, 'shorts')
      // Out of time: the rule tells what the list did not reach.
      if ('late' in answered) break
      if (!answered.ok) {
        // A list YouTube does not document may be gone, or missing for a channel: the rule tells
        // the uploads apart. Anything else stops the run, and the next one reads them again.
        if (answered.status === 404 || (answered.status === 403 && !isRunError(answered.error))) {
          note('shorts-list-unavailable')
        } else if (!error) {
          error = answered.error
          next = start
        }
        break
      }
      const page = readPage(answered.answer)
      if (!page) {
        note('shorts-list-unavailable')
        break
      }
      const entries = readListed(page.items)
      for (const entry of entries) list.ids.add(entry.videoId)
      shorts = list
      if (!page.next) {
        list.coveredFrom = Number.NEGATIVE_INFINITY
        break
      }
      for (const entry of entries)
        if (entry.publishedAt !== null)
          list.coveredFrom = Math.min(list.coveredFrom, entry.publishedAt)
      if (list.coveredFrom <= oldest) break
      token = page.next
    }
  }

  for (const video of chosen) {
    const shaped = shapeOrReason(video, channel, shorts, config)
    if ('reason' in shaped) {
      result.unreadable.push({
        uri: `https://www.youtube.com/watch?v=${video.id}`,
        reason: shaped.reason,
      })
      continue
    }
    if (shaped.byRule) note('kind-by-rule')
    result.items.push(shaped.item)
  }
  return { ...result, cursor: next, error }
}

/** Errors that stop a run whatever list they came from: the key, the quota, the rate. */
const isRunError = (error: PullError) =>
  error.kind === 'bad-key' || error.kind === 'quota' || error.kind === 'rate-limited'
