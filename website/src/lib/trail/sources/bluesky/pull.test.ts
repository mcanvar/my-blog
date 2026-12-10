import { describe, expect, it, vi } from 'vitest'
import { feedItem, OTHER, OWNER, postUri, repost } from '../../../../test/bluesky'
import type { BlueskyConfig } from './feed'
import { pullBluesky } from './pull'

const config: BlueskyConfig = { did: OWNER, cutoff: '2025-08-04T16:55:58.930Z', defaultLang: 'tr' }
const quick = { pauseMs: 0 }

/** A post a given number of days before the newest one. */
const post = (days: number) =>
  feedItem({
    rkey: `3m${String(days).padStart(11, '0')}`,
    createdAt: new Date(Date.parse('2026-12-04T11:19:24.319Z') - days * 86_400_000).toISOString(),
  })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

/** A fetch that answers each request in turn, and records what was asked. */
function answers(...replies: (Response | Error | ((signal: AbortSignal) => Promise<Response>))[]) {
  const asked: URL[] = []
  let active = 0
  let overlapped = false
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    asked.push(new URL(String(url)))
    active++
    if (active > 1) overlapped = true
    try {
      const reply = replies.shift()
      if (!reply) throw new Error('No more answers')
      if (reply instanceof Error) throw reply
      if (typeof reply === 'function') return await reply(init!.signal!)
      return reply
    } finally {
      active--
    }
  })
  return { fetch: fetch as unknown as typeof globalThis.fetch, asked, overlapped: () => overlapped }
}

describe('pulling the Bluesky feed', () => {
  it('asks for all the account’s posts with its replies, a hundred at a time, newest first', async () => {
    const api = answers(json({ feed: [post(0)] }))
    const result = await pullBluesky({ config, cursor: null, fetch: api.fetch, limits: quick })
    expect(api.asked).toHaveLength(1)
    const url = api.asked[0]!
    expect(url.origin + url.pathname).toBe(
      'https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed'
    )
    expect(Object.fromEntries(url.searchParams)).toEqual({
      actor: OWNER,
      filter: 'posts_with_replies',
      limit: '100',
    })
    expect(result).toMatchObject({ pages: 1, cursor: null, error: null })
    expect(result.items).toHaveLength(1)
  })

  it('pages with the cursor, one request at a time, until the end of the feed', async () => {
    const api = answers(
      json({ feed: [post(0), repost('3mrepost00001'), post(1)], cursor: 'c1' }),
      json({ feed: [], cursor: 'c2' }),
      json({ feed: [post(2), post(1)] })
    )
    const result = await pullBluesky({ config, cursor: null, fetch: api.fetch, limits: quick })
    expect(api.asked.map((url) => url.searchParams.get('cursor'))).toEqual([null, 'c1', 'c2'])
    expect(api.overlapped()).toBe(false)
    // A page shorter than asked for, even an empty one, is not the end; a page without a cursor is.
    expect(result.pages).toBe(3)
    expect(result.cursor).toBeNull()
    // The same post on two pages comes in once.
    expect(result.items.map((i) => i.externalId)).toEqual([
      '3m00000000000',
      '3m00000000001',
      '3m00000000002',
    ])
    expect(result.skipped).toEqual({ repost: 1 })
  })

  it('stops at the page that reaches the cut-off', async () => {
    const old = feedItem({ rkey: '3lold00000001', createdAt: '2025-08-04T10:04:54.000Z' })
    const api = answers(
      json({ feed: [post(0)], cursor: 'c1' }),
      json({ feed: [post(1), old, post(600)], cursor: 'c2' }),
      json({ feed: [post(700)] })
    )
    const result = await pullBluesky({ config, cursor: null, fetch: api.fetch, limits: quick })
    expect(api.asked).toHaveLength(2)
    expect(result.cursor).toBeNull()
    expect(result.items).toHaveLength(2)
    expect(result.skipped).toEqual({ 'before-cutoff': 2 })
  })

  it('reads the whole feed without a cut-off', async () => {
    const api = answers(
      json({ feed: [post(0)], cursor: 'c1' }),
      json({ feed: [feedItem({ rkey: '3fold00000001', createdAt: '2018-05-09T06:47:29.000Z' })] })
    )
    const result = await pullBluesky({
      config: { ...config, cutoff: null },
      cursor: null,
      fetch: api.fetch,
      limits: quick,
    })
    expect(result.items).toHaveLength(2)
    expect(result.cursor).toBeNull()
  })

  it('stops at the page limit and returns the cursor a later run continues from', async () => {
    const api = answers(
      json({ feed: [post(0)], cursor: 'c1' }),
      json({ feed: [post(1)], cursor: 'c2' })
    )
    const first = await pullBluesky({
      config,
      cursor: null,
      fetch: api.fetch,
      limits: { ...quick, pages: 2 },
    })
    expect(first).toMatchObject({ pages: 2, cursor: 'c2', error: null })

    const later = answers(json({ feed: [post(2)] }))
    const second = await pullBluesky({
      config,
      cursor: first.cursor,
      fetch: later.fetch,
      limits: quick,
    })
    expect(later.asked[0]!.searchParams.get('cursor')).toBe('c2')
    expect(second).toMatchObject({ pages: 1, cursor: null })
  })

  it('pauses between requests', async () => {
    vi.useFakeTimers()
    try {
      const api = answers(json({ feed: [post(0)], cursor: 'c1' }), json({ feed: [post(1)] }))
      const run = pullBluesky({ config, cursor: null, fetch: api.fetch, limits: { pauseMs: 500 } })
      await vi.advanceTimersByTimeAsync(0)
      expect(api.asked).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(499)
      expect(api.asked).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(1)
      expect((await run).pages).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('counting threads while pulling', () => {
  const owner = (rkey: string) => postUri(rkey, OWNER)
  /** A post of the owner's own thread under `root`, a number of days before the newest one. */
  const next = (days: number, rkey: string, root: string, parent = root) =>
    feedItem({
      rkey,
      createdAt: new Date(Date.parse('2026-12-04T11:19:24.319Z') - days * 86_400_000).toISOString(),
      reply: { parent: owner(parent), root: owner(root) },
    })
  const thread = (result: Awaited<ReturnType<typeof pullBluesky>>, rkey: string) => {
    const item = result.items.find((i) => i.externalId === rkey)!
    return { threadMore: item.payload.threadMore, incomplete: item.incomplete }
  }
  const root = '3m00000000005'

  it('counts the owner’s own posts down a thread the API gives no count for, across pages', async () => {
    const api = answers(
      json({
        feed: [
          next(1, '3mcont0000003', root, '3mcont0000002'),
          next(2, '3mcont0000002', root, '3mcont0000001'),
          // Someone else's reply in the thread, and a reply to someone else, count for nothing.
          feedItem({
            rkey: '3mreply000001',
            reply: { parent: postUri('x', OTHER), root: owner(root) },
          }),
        ],
        cursor: 'c1',
      }),
      json({
        // The same post again at a page boundary counts once.
        feed: [next(2, '3mcont0000002', root, '3mcont0000001'), next(3, '3mcont0000001', root)],
        cursor: 'c2',
      }),
      json({ feed: [post(5), post(6)] })
    )
    const result = await pullBluesky({ config, cursor: null, fetch: api.fetch, limits: quick })
    expect(thread(result, root)).toEqual({ threadMore: 3, incomplete: undefined })
    // A first post nothing follows is known to be a single post.
    expect(thread(result, '3m00000000006')).toEqual({ threadMore: 0, incomplete: undefined })
  })

  it('takes the API’s count when it gives one', async () => {
    const first = feedItem({ rkey: root, thread: { index: 1, count: 6 } })
    const api = answers(json({ feed: [next(1, '3mcont0000001', root), first] }))
    const result = await pullBluesky({ config, cursor: null, fetch: api.fetch, limits: quick })
    expect(thread(result, root)).toEqual({ threadMore: 5, incomplete: undefined })
  })

  it('knows the count when it stops early after the first post, but not when it began at a cursor', async () => {
    const pages = () =>
      answers(
        json({ feed: [next(1, '3mcont0000001', root), post(5)], cursor: 'c1' }),
        json({ error: 'InternalServerError' }, 502)
      )
    // Stopped by the page limit, or by an error, after reading the first post: every
    // continuation came before it, so the count is whole.
    const limited = await pullBluesky({
      config,
      cursor: null,
      fetch: pages().fetch,
      limits: { ...quick, pages: 1 },
    })
    expect(limited.cursor).toBe('c1')
    expect(thread(limited, root)).toEqual({ threadMore: 1, incomplete: undefined })
    const failed = await pullBluesky({ config, cursor: null, fetch: pages().fetch, limits: quick })
    expect(failed.error?.kind).toBe('server')
    expect(thread(failed, root)).toEqual({ threadMore: 1, incomplete: undefined })

    // Continuing from a cursor: what came before it was read by another run.
    const later = await pullBluesky({ config, cursor: 'c0', fetch: pages().fetch, limits: quick })
    expect(thread(later, root)).toEqual({ threadMore: 0, incomplete: ['threadMore'] })
  })
})

describe('pulling the Bluesky feed when something fails', () => {
  async function failed(cursor: string | null, ...replies: Parameters<typeof answers>) {
    const api = answers(json({ feed: [post(0)], cursor: 'c1' }), ...replies)
    const result = await pullBluesky({
      config,
      cursor,
      fetch: api.fetch,
      limits: { ...quick, timeoutMs: 20 },
    })
    // What was read before the failure is kept.
    expect(result.items.map((i) => i.externalId)).toEqual(['3m00000000000'])
    expect(result.pages).toBe(1)
    return result
  }

  it('says an unknown account is unknown', async () => {
    const result = await failed(
      null,
      json({ error: 'InvalidRequest', message: 'Profile not found' }, 400)
    )
    expect(result.error).toEqual({
      kind: 'actor-not-found',
      status: 400,
      message: 'Bluesky has no account with this DID. Check the DID in the source’s settings.',
    })
    expect(result.cursor).toBe('c1')
  })

  it('passes on what Bluesky says about any other refused request', async () => {
    const result = await failed(
      null,
      json(
        {
          error: 'InvalidRequest',
          message: 'Invalid app.bsky.feed.getAuthorFeed params: Invalid AT identifier',
        },
        400
      )
    )
    expect(result.error).toEqual({
      kind: 'bad-request',
      status: 400,
      message:
        'Bluesky refused the request: Invalid app.bsky.feed.getAuthorFeed params: Invalid AT identifier',
    })
    expect((await failed(null, new Response('nope', { status: 404 }))).error?.message).toBe(
      'Bluesky refused the request: HTTP 404'
    )
  })

  it('starts again from the newest post after a cursor Bluesky cannot continue from', async () => {
    const result = await failed(
      'c0',
      json({ error: 'InternalServerError', message: 'Internal Server Error' }, 500)
    )
    expect(result.error).toMatchObject({ kind: 'bad-cursor', status: 500 })
    expect(result.cursor).toBeNull()
  })

  it('tries again from the same place after a server error, a rate limit or a timeout', async () => {
    const server = await failed(null, json({ error: 'InternalServerError' }, 502))
    expect(server.error).toMatchObject({ kind: 'server', status: 502 })
    expect(server.cursor).toBe('c1')

    const busy = await failed(null, json({ error: 'RateLimitExceeded' }, 429))
    expect(busy.error).toMatchObject({ kind: 'rate-limited', status: 429 })
    expect(busy.cursor).toBe('c1')

    const slow = await failed(
      null,
      (signal) =>
        new Promise<Response>((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason))
        )
    )
    expect(slow.error).toMatchObject({ kind: 'timeout', status: null })
    expect(slow.cursor).toBe('c1')

    const offline = await failed(null, new TypeError('fetch failed'))
    expect(offline.error).toMatchObject({ kind: 'network', status: null })
    expect(offline.cursor).toBe('c1')
  })

  it('says when an answer is not a page of posts', async () => {
    for (const body of ['<html>', JSON.stringify({ posts: [] }), JSON.stringify({ feed: {} })]) {
      const result = await failed(null, new Response(body, { status: 200 }))
      expect(result.error).toMatchObject({ kind: 'bad-answer', status: 200 })
      expect(result.cursor).toBe('c1')
    }
  })

  it('fails on the first request too, with nothing read', async () => {
    const api = answers(json({ error: 'InvalidRequest', message: 'Profile not found' }, 400))
    const result = await pullBluesky({ config, cursor: null, fetch: api.fetch, limits: quick })
    expect(result).toMatchObject({ items: [], pages: 0, cursor: null })
    expect(result.error?.kind).toBe('actor-not-found')
  })
})
