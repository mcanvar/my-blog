import type { StoredBlueskyPayload } from '../../entry'
import type { PullContext, PullError, PullErrorKind, PullLimits, PullResult } from '../adapter'
import {
  readFeedPage,
  type BlueskyConfig,
  type BlueskyIncoming,
  type BlueskyNote,
  type BlueskySkip,
} from './feed'
import { threadCount } from './threads'

export const BLUESKY_API = 'https://public.api.bsky.app'

/**
 * `posts_with_replies` returns every post of the account and its reposts. Replies never become
 * items, but the owner's replies in their own threads are what counts a thread the API gives no
 * count for (see `threads.ts`). `posts_no_replies` would return exactly the items, without those
 * counts; `posts_and_author_threads` leaves out some of the owner's thread posts.
 */
const FILTER = 'posts_with_replies'
const PAGE_SIZE = 100

export const DEFAULT_PULL_LIMITS: PullLimits = { pages: 10, timeoutMs: 15_000, pauseMs: 500 }

export type BlueskyPull = PullResult<StoredBlueskyPayload, BlueskySkip, BlueskyNote>

type BlueskyPullErrorKind = Exclude<PullErrorKind, 'channel-not-found' | 'bad-key' | 'quota'>

const MESSAGES: Record<BlueskyPullErrorKind, string> = {
  'actor-not-found':
    'Bluesky has no account with this DID. Check the DID in the source’s settings.',
  'bad-request': 'Bluesky refused the request',
  'bad-cursor':
    'Bluesky could not continue from where the last run stopped. The next run starts again from the newest post.',
  'rate-limited': 'Bluesky asked to slow down. The next run tries again.',
  server: 'Bluesky had a problem answering. The next run tries again.',
  timeout: 'Bluesky did not answer in time. The next run tries again.',
  network: 'Bluesky could not be reached. The next run tries again.',
  'bad-answer': 'Bluesky’s answer was not a page of posts. The next run tries again.',
}

function failure(kind: BlueskyPullErrorKind, status: number | null, detail?: string): PullError {
  return { kind, status, message: detail ? `${MESSAGES[kind]}: ${detail}` : MESSAGES[kind] }
}

/** What an error answer says, as far as it says anything. */
function errorOf(answer: unknown): { error: string; message: string } {
  const value = answer && typeof answer === 'object' ? (answer as Record<string, unknown>) : {}
  return {
    error: typeof value.error === 'string' ? value.error : '',
    message: typeof value.message === 'string' ? value.message.slice(0, 300) : '',
  }
}

function answerError(status: number, answer: unknown, withCursor: boolean): PullError {
  const { error, message } = errorOf(answer)
  if (status === 400 && /profile not found|actor not found/i.test(`${error} ${message}`))
    return failure('actor-not-found', status)
  if (status === 429) return failure('rate-limited', status)
  if (status >= 500) return failure(withCursor && status === 500 ? 'bad-cursor' : 'server', status)
  return failure('bad-request', status, message || error || `HTTP ${status}`)
}

const pause = (ms: number) =>
  ms > 0 ? new Promise<void>((resolve) => setTimeout(resolve, ms)) : Promise.resolve()

/**
 * Pages the account's feed newest first, one request at a time, until the cut-off, the end of the
 * feed or the page limit, and returns what it read. A run that hits the page limit returns the
 * cursor to continue from; a run that fails returns what it read before, the error, and the
 * cursor to try again from (none after a cursor Bluesky could not continue from).
 */
export async function pullBluesky({
  config,
  cursor: start,
  fetch,
  limits,
}: PullContext<BlueskyConfig>): Promise<BlueskyPull> {
  const { pages: maxPages, timeoutMs, pauseMs } = { ...DEFAULT_PULL_LIMITS, ...limits }
  const result: BlueskyPull = {
    items: [],
    skipped: {},
    unreadable: [],
    notes: {},
    cursor: start,
    pages: 0,
    error: null,
  }
  const seen = new Set<string>()
  const continuations = new Map<string, Set<string>>()
  let cursor = start
  /** The run's result, with the threads it read counted. */
  const done = (rest: Pick<BlueskyPull, 'cursor' | 'error'>): BlueskyPull => ({
    ...result,
    ...rest,
    items: result.items.map((item) => counted(item, continuations, start === null)),
  })

  while (result.pages < maxPages) {
    if (result.pages > 0) await pause(pauseMs)
    const params = new URLSearchParams({ actor: config.did, filter: FILTER, limit: `${PAGE_SIZE}` })
    if (cursor) params.set('cursor', cursor)
    const url = `${BLUESKY_API}/xrpc/app.bsky.feed.getAuthorFeed?${params}`

    let status: number
    let answer: unknown
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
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
      return done({ cursor, error: failure(kind, null) })
    }

    if (status !== 200) {
      const error = answerError(status, answer, cursor !== null)
      return done({ cursor: error.kind === 'bad-cursor' ? null : cursor, error })
    }
    const page = readFeedPage(answer, config)
    if (!page) return done({ cursor, error: failure('bad-answer', status) })

    result.pages += 1
    for (const item of page.items) {
      if (seen.has(item.externalId)) continue
      seen.add(item.externalId)
      result.items.push(item)
    }
    for (const [reason, n] of Object.entries(page.skipped) as [BlueskySkip, number][])
      result.skipped[reason] = (result.skipped[reason] ?? 0) + n
    for (const [reason, n] of Object.entries(page.notes) as [BlueskyNote, number][])
      result.notes[reason] = (result.notes[reason] ?? 0) + n
    result.unreadable.push(...page.unreadable)
    for (const { root, rkey } of page.continuations) {
      if (!continuations.has(root)) continuations.set(root, new Set())
      continuations.get(root)!.add(rkey)
    }

    if (page.reachedCutoff || !page.cursor) return done({ cursor: null, error: null })
    cursor = page.cursor
  }
  return done({ cursor, error: null })
}

/** The item with its thread counted from what the run read, when the API gave no count. */
function counted(
  item: BlueskyIncoming,
  continuations: Map<string, Set<string>>,
  fromNewest: boolean
): BlueskyIncoming {
  if (!item.incomplete?.includes('threadMore')) return item
  const count = threadCount(null, continuations.get(item.externalId)?.size ?? 0, fromNewest)
  if (!count.known) return item
  const { incomplete, ...rest } = item
  const left = incomplete.filter((field) => field !== 'threadMore')
  return {
    ...rest,
    payload: { ...item.payload, threadMore: count.threadMore },
    ...(left.length > 0 ? { incomplete: left } : {}),
  }
}
