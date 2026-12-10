import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CHANNEL,
  channelAnswer,
  playlistAnswer,
  vid,
  videoResource,
  videosAnswer,
} from '../../../../test/youtube'
import { pullYouTube } from './pull'

/* A run with a deadline: what the sync gives it so that "Sync now" fits AppSync's 30 seconds. */

const config = { channelId: CHANNEL, cutoff: null, defaultLang: 'tr' as const }
const json = (body: unknown) => new Response(JSON.stringify(body))
const T0 = Date.parse('2026-12-10T12:00:00Z')

/** Answers in turn; each takes `ms` (on the fake clock), or never comes when `ms` is null. */
function slow(ms: number | null, ...replies: Response[]) {
  const asked: URL[] = []
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    asked.push(new URL(String(url)))
    if (ms === null)
      return new Promise<Response>((_, reject) =>
        init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason), { once: true })
      )
    vi.setSystemTime(Date.now() + ms)
    return replies.shift() ?? json({ items: [] })
  })
  return { fetch: fetch as unknown as typeof globalThis.fetch, asked }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('pulling with a deadline', () => {
  it('stops asking before the deadline, as at its page limit, with the cursor to continue from', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    const api = slow(
      4_000,
      json(channelAnswer()),
      json(playlistAnswer([[vid('a'), '2026-12-01T10:00:00Z']], 'p2')),
      json(videosAnswer(videoResource({ id: vid('a'), publishedAt: '2026-12-01T10:00:00Z' })))
    )
    const result = await pullYouTube({
      config,
      cursor: null,
      fetch: api.fetch,
      secret: 'testkey',
      limits: { pauseMs: 0, deadline: T0 + 12_500 },
    })
    // At 12 seconds less than one is left: the next page and the Shorts list are not asked for.
    expect(api.asked.map((url) => url.pathname.split('/').pop())).toEqual([
      'channels',
      'playlistItems',
      'videos',
    ])
    expect(result).toMatchObject({ pages: 1, cursor: 'p2', error: null, quota: 3 })
    expect(result.items.map((i) => i.externalId)).toEqual([vid('a')])
    expect(result.notes).toEqual({ 'kind-by-rule': 1 })
  })

  it('cuts a request off at the deadline, and calls that the end of its time, not a failure', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    const asked: number[] = []
    const fetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      asked.push(Date.now())
      if (asked.length === 1) return json(channelAnswer())
      // The uploads never answer: the deadline, not the request's own timeout, ends the wait.
      return new Promise<Response>((_, reject) =>
        init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason), { once: true })
      )
    })
    const started = performance.now()
    const result = await pullYouTube({
      config,
      cursor: 'p5',
      fetch: fetch as unknown as typeof globalThis.fetch,
      secret: 'testkey',
      limits: { pauseMs: 0, timeoutMs: 60_000, deadline: T0 + 1_200 },
    })
    expect(performance.now() - started).toBeLessThan(5_000)
    expect(result).toMatchObject({ pages: 0, cursor: 'p5', error: null, quota: 2 })
  })

  it('is not done when it runs out of time before the newest page', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    const api = slow(3_000, json(channelAnswer()))
    const result = await pullYouTube({
      config,
      cursor: null,
      fetch: api.fetch,
      secret: 'testkey',
      limits: { pauseMs: 0, deadline: T0 + 3_500 },
    })
    expect(api.asked).toHaveLength(1)
    expect(result).toMatchObject({
      pages: 0,
      cursor: null,
      error: {
        kind: 'timeout',
        message: 'YouTube did not answer in time. The next run tries again.',
      },
    })
  })

  it('asks nothing at all once the deadline has passed', async () => {
    const api = slow(0)
    const result = await pullYouTube({
      config,
      cursor: 'p3',
      fetch: api.fetch,
      secret: 'testkey',
      limits: { deadline: Date.now() - 1 },
    })
    expect(api.asked).toEqual([])
    expect(result).toMatchObject({ cursor: 'p3', error: null, quota: 0, items: [] })
  })
})
