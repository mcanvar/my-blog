import { describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  CHANNEL,
  channelAnswer,
  errorAnswer,
  playlistAnswer,
  SHORTS,
  UPLOADS,
  vid,
  videoResource,
  videosAnswer,
} from '../../../../test/youtube'
import { pullYouTube, type YouTubePullContext } from './pull'
import type { YouTubeConfig } from './videos'

const config: YouTubeConfig = {
  channelId: CHANNEL,
  cutoff: '2025-08-04T12:00:00Z',
  defaultLang: 'tr',
}
const KEY = 'testkey'
const quick = { pauseMs: 0 }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

type Reply = Response | Error | ((signal: AbortSignal) => Promise<Response>)

/** A fetch that answers each request in turn, and records what was asked and with which headers. */
function answers(...replies: Reply[]) {
  const asked: { url: URL; headers: Headers }[] = []
  let active = 0
  let overlapped = false
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    asked.push({ url: new URL(String(url)), headers: new Headers(init?.headers) })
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
  return {
    fetch: fetch as unknown as typeof globalThis.fetch,
    asked,
    paths: () => asked.map(({ url }) => url.pathname.replace('/youtube/v3/', '')),
    overlapped: () => overlapped,
  }
}

const pull = (api: ReturnType<typeof answers>, extra: Partial<YouTubePullContext> = {}) =>
  pullYouTube({ config, cursor: null, fetch: api.fetch, secret: KEY, limits: quick, ...extra })

/** A video published a number of days before 1 December 2026, as the API lists and returns it. */
const day = (days: number) =>
  new Date(Date.parse('2026-12-01T10:00:00Z') - days * 86_400_000).toISOString()
const listed = (name: string, days: number): [string, string] => [vid(name), day(days)]
const video = (name: string, days: number, extra = {}) =>
  videoResource({ id: vid(name), publishedAt: day(days), ...extra })
const short = (name: string, days: number) =>
  video(name, days, { duration: 'PT41S', player: [563, 1000] })

describe('pulling the channel’s uploads', () => {
  it('asks for the channel, its uploads and their videos, then its Shorts, with the key in a header', async () => {
    const api = answers(
      json(channelAnswer()),
      json(playlistAnswer([listed('v', 1), listed('s', 2)])),
      json(videosAnswer(video('v', 1), short('s', 2))),
      json(playlistAnswer([listed('s', 2)]))
    )
    const result = await pull(api)
    expect(api.paths()).toEqual(['channels', 'playlistItems', 'videos', 'playlistItems'])
    expect(api.asked.every(({ url }) => url.origin === 'https://www.googleapis.com')).toBe(true)
    const [channel, uploads, videos, shorts] = api.asked.map(({ url }) =>
      Object.fromEntries(url.searchParams)
    )
    expect(channel).toEqual({ part: 'snippet,contentDetails', id: CHANNEL, maxResults: '1' })
    expect(uploads).toEqual({ part: 'contentDetails', playlistId: UPLOADS, maxResults: '50' })
    expect(videos).toEqual({
      part: 'snippet,contentDetails,status,statistics,player',
      id: `${vid('v')},${vid('s')}`,
      maxWidth: '1000',
      maxHeight: '1000',
      maxResults: '50',
    })
    expect(shorts).toEqual({ part: 'contentDetails', playlistId: SHORTS, maxResults: '50' })
    for (const { url, headers } of api.asked) {
      expect(headers.get('x-goog-api-key')).toBe(KEY)
      expect(url.href).not.toContain(KEY)
    }
    expect(result).toMatchObject({ pages: 1, cursor: null, error: null, quota: 4 })
    expect(result.items.map((i) => [i.externalId, i.payload.kind])).toEqual([
      [vid('v'), 'video'],
      [vid('s'), 'short'],
    ])
    expect(result.notes).toEqual({})
  })

  it('pages one request at a time until the end of the uploads', async () => {
    const api = answers(
      json(channelAnswer()),
      json(playlistAnswer([listed('a', 1)], 'p2')),
      json(videosAnswer(video('a', 1))),
      json(playlistAnswer([listed('b', 2), listed('a', 1)], 'p3')),
      json(videosAnswer(video('b', 2))),
      json(playlistAnswer([listed('c', 3)])),
      json(videosAnswer(video('c', 3))),
      json(playlistAnswer([]))
    )
    const result = await pull(api)
    expect(api.asked.map(({ url }) => url.searchParams.get('pageToken'))).toEqual([
      null,
      null,
      null,
      'p2',
      null,
      'p3',
      null,
      null,
    ])
    expect(api.overlapped()).toBe(false)
    expect(result).toMatchObject({ pages: 3, cursor: null, error: null, quota: 8 })
    // The same upload on two pages comes in once, and is asked for once.
    expect(result.items.map((i) => i.externalId)).toEqual([vid('a'), vid('b'), vid('c')])
    expect(api.asked[4]!.url.searchParams.get('id')).toBe(vid('b'))
    expect(result.skipped).toEqual({})
  })

  it('stops at the page that reaches the cut-off, and asks only for what is after it', async () => {
    const api = answers(
      json(channelAnswer()),
      json(playlistAnswer([listed('a', 1)], 'p2')),
      json(videosAnswer(video('a', 1))),
      json(
        playlistAnswer(
          [listed('b', 2), ['oldoldoldol', '2025-08-04T11:00:00Z'], listed('c', 600)],
          'p3'
        )
      ),
      json(videosAnswer(video('b', 2))),
      json(playlistAnswer([]))
    )
    const result = await pull(api)
    expect(api.asked[4]!.url.searchParams.get('id')).toBe(vid('b'))
    expect(result).toMatchObject({ pages: 2, cursor: null, error: null })
    expect(result.items.map((i) => i.externalId)).toEqual([vid('a'), vid('b')])
    expect(result.skipped).toEqual({ 'before-cutoff': 2 })
  })

  it('asks for no videos when a whole page is older than the cut-off', async () => {
    const api = answers(
      json(channelAnswer()),
      json(playlistAnswer([['oldoldoldol', '2024-01-01T00:00:00Z']], 'p2'))
    )
    const result = await pull(api)
    expect(api.paths()).toEqual(['channels', 'playlistItems'])
    expect(result).toMatchObject({ items: [], pages: 1, cursor: null, quota: 2 })
  })

  it('reads every upload without a cut-off', async () => {
    const api = answers(
      json(channelAnswer()),
      json(playlistAnswer([listed('a', 1), listed('b', 4000)])),
      json(videosAnswer(video('a', 1), video('b', 4000))),
      json(playlistAnswer([]))
    )
    const result = await pull(api, { config: { ...config, cutoff: null } })
    expect(result.items).toHaveLength(2)
  })

  it('stops at the page limit and returns the cursor a later run continues from', async () => {
    const api = answers(
      json(channelAnswer()),
      json(playlistAnswer([listed('a', 1)], 'p2')),
      json(videosAnswer(video('a', 1))),
      json(playlistAnswer([listed('b', 2)], 'p3')),
      json(videosAnswer(video('b', 2))),
      json(playlistAnswer([]))
    )
    const first = await pull(api, { limits: { ...quick, pages: 2 } })
    expect(first).toMatchObject({ pages: 2, cursor: 'p3', error: null })

    const later = answers(
      json(channelAnswer()),
      json(playlistAnswer([listed('c', 3)])),
      json(videosAnswer(video('c', 3))),
      json(playlistAnswer([]))
    )
    const next = await pull(later, { cursor: 'p3' })
    expect(later.asked[1]!.url.searchParams.get('pageToken')).toBe('p3')
    expect(next).toMatchObject({ cursor: null, error: null })
    expect(next.items.map((i) => i.externalId)).toEqual([vid('c')])
  })

  it('waits between requests and gives each its own deadline', async () => {
    vi.useFakeTimers()
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const api = answers(
      json(channelAnswer()),
      // Never answers: the deadline ends it.
      (signal) =>
        new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        )
    )
    const running = pull(api, { limits: { pauseMs: 300, timeoutMs: 1000 } })
    await vi.advanceTimersByTimeAsync(299)
    expect(api.asked).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(api.asked).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1000)
    const result = await running
    expect(result.error).toEqual({
      kind: 'timeout',
      status: null,
      message: 'YouTube did not answer in time. The next run tries again.',
    })
  })
})

describe('what a run leaves out', () => {
  it('counts each upload that is not ready or not his to show, by reason', async () => {
    const api = answers(
      json(channelAnswer()),
      json(
        playlistAnswer([
          listed('ok', 1),
          listed('private', 2),
          listed('live', 3),
          listed('kids', 4),
          listed('gone', 5),
          listed('noembed', 6),
          [vid('secret'), null],
        ])
      ),
      json(
        videosAnswer(
          video('ok', 1),
          video('private', 2, { privacy: 'private' }),
          video('live', 3, { live: 'live' }),
          video('kids', 4, { madeForKids: true }),
          video('noembed', 6, { embeddable: false })
        )
      ),
      json(playlistAnswer([]))
    )
    const result = await pull(api)
    expect(result.items.map((i) => i.externalId)).toEqual([vid('ok')])
    expect(result.skipped).toEqual({
      'not-public': 1,
      live: 1,
      'made-for-kids': 1,
      'not-embeddable': 1,
      unavailable: 2,
    })
  })

  it('reports a video it cannot read, skips it, and takes the rest', async () => {
    const api = answers(
      json(channelAnswer()),
      json(playlistAnswer([listed('ok', 1), listed('bad', 2), listed('zero', 3)])),
      json(
        videosAnswer(video('ok', 1), { id: vid('bad') }, video('zero', 3, { duration: 'PT0S' }))
      ),
      json(playlistAnswer([]))
    )
    const result = await pull(api)
    expect(result.items.map((i) => i.externalId)).toEqual([vid('ok')])
    expect(result.unreadable).toEqual([
      {
        uri: `https://www.youtube.com/watch?v=${vid('bad')}`,
        reason: expect.stringMatching(/^The video cannot be read at snippet/),
      },
      { uri: `https://www.youtube.com/watch?v=${vid('zero')}`, reason: 'It has no duration' },
    ])
    expect(result.skipped).toEqual({})
  })
})

describe('telling Shorts from videos', () => {
  it('reads the Shorts list only as far back as the uploads it read', async () => {
    const api = answers(
      json(channelAnswer()),
      json(playlistAnswer([listed('s1', 1), listed('v1', 2), listed('s2', 30)])),
      json(videosAnswer(short('s1', 1), short('v1', 2), video('s2', 30))),
      json(playlistAnswer([listed('s1', 1), listed('x', 10)], 'sh2')),
      json(playlistAnswer([listed('s2', 30), listed('y', 40)], 'sh3'))
    )
    const result = await pull(api)
    expect(api.asked.slice(3).map(({ url }) => url.searchParams.get('pageToken'))).toEqual([
      null,
      'sh2',
    ])
    // A vertical minute that is not in the list is a video; a long one that is, a Short.
    expect(result.items.map((i) => [i.externalId, i.payload.kind])).toEqual([
      [vid('s1'), 'short'],
      [vid('v1'), 'video'],
      [vid('s2'), 'short'],
    ])
    expect(result.items.every((i) => !i.incomplete)).toBe(true)
    expect(result.quota).toBe(5)
  })

  it('tells by the rule what the Shorts list’s page limit leaves', async () => {
    const api = answers(
      json(channelAnswer()),
      json(playlistAnswer([listed('new', 1), listed('old', 90)])),
      json(videosAnswer(short('new', 1), short('old', 90))),
      json(playlistAnswer([listed('new', 1), listed('x', 10)], 'sh2'))
    )
    const result = await pull(api, { limits: { ...quick, shortsPages: 1 } })
    expect(result.items.map((i) => [i.externalId, i.payload.kind, i.incomplete])).toEqual([
      [vid('new'), 'short', undefined],
      [vid('old'), 'short', ['kind']],
    ])
    expect(result.notes).toEqual({ 'kind-by-rule': 1 })
    expect(result.error).toBeNull()
  })

  for (const [status, reason] of [
    [404, 'playlistNotFound'],
    [403, 'playlistItemsNotAccessible'],
  ] as const) {
    it(`tells them all by the rule when the Shorts list answers ${status}`, async () => {
      const api = answers(
        json(channelAnswer()),
        json(playlistAnswer([listed('s', 1), listed('v', 2)])),
        json(videosAnswer(short('s', 1), video('v', 2))),
        json(errorAnswer(status, reason, 'The playlist cannot be found.'), status)
      )
      const result = await pull(api)
      expect(result.error).toBeNull()
      expect(result.items.map((i) => [i.payload.kind, i.incomplete])).toEqual([
        ['short', ['kind']],
        ['video', ['kind']],
      ])
      expect(result.notes).toEqual({ 'shorts-list-unavailable': 1, 'kind-by-rule': 2 })
    })
  }

  it('stops the run when the Shorts list fails for another reason, to read it all again', async () => {
    const api = answers(
      json(channelAnswer()),
      json(playlistAnswer([listed('s', 1)], 'p2')),
      json(videosAnswer(short('s', 1))),
      json(
        errorAnswer(
          403,
          'quotaExceeded',
          'The request cannot be completed because you have exceeded your quota.'
        ),
        403
      )
    )
    const result = await pull(api, { limits: { ...quick, pages: 1 } })
    expect(result.error?.kind).toBe('quota')
    expect(result.cursor).toBeNull()
    expect(result.items.map((i) => i.incomplete)).toEqual([['kind']])
  })

  it('asks for no Shorts list when no upload came in', async () => {
    const api = answers(json(channelAnswer()), json(playlistAnswer([])))
    const result = await pull(api)
    expect(api.paths()).toEqual(['channels', 'playlistItems'])
    expect(result.quota).toBe(2)
  })
})

describe('when YouTube refuses', () => {
  const failing = (status: number, body: unknown) => async () => {
    const api = answers(json(body, status))
    return pull(api)
  }

  it('says so when there is no key, without asking', async () => {
    const api = answers()
    const result = await pull(api, { secret: '' })
    expect(api.asked).toHaveLength(0)
    expect(result.error).toMatchObject({ kind: 'bad-key', status: null })
  })

  it('names each failure the API documents in words the owner can act on', async () => {
    const cases: [number, unknown, string][] = [
      [
        400,
        errorAnswer(400, 'badRequest', 'API key not valid. Please pass a valid API key.'),
        'bad-key',
      ],
      [
        400,
        {
          error: {
            code: 400,
            message: 'Bad',
            errors: [],
            details: [{ reason: 'API_KEY_INVALID' }],
          },
        },
        'bad-key',
      ],
      [
        403,
        errorAnswer(403, 'forbidden', 'Requests to this API are blocked.', 'PERMISSION_DENIED'),
        'bad-request',
      ],
      [
        403,
        {
          error: {
            code: 403,
            message: 'Blocked.',
            details: [{ reason: 'API_KEY_SERVICE_BLOCKED' }],
          },
        },
        'bad-key',
      ],
      [
        403,
        errorAnswer(
          403,
          'accessNotConfigured',
          'YouTube Data API v3 has not been used in project 1.'
        ),
        'bad-key',
      ],
      [403, errorAnswer(403, 'quotaExceeded', 'You have exceeded your quota.'), 'quota'],
      [403, errorAnswer(403, 'rateLimitExceeded', 'Slow down.'), 'rate-limited'],
      [
        429,
        errorAnswer(429, 'tooMany', 'Too many requests.', 'RESOURCE_EXHAUSTED'),
        'rate-limited',
      ],
      [404, errorAnswer(404, 'channelNotFound', 'Channel not found.'), 'channel-not-found'],
      [500, errorAnswer(500, 'backendError', 'Backend Error'), 'server'],
      [503, 'Service Unavailable', 'server'],
      [400, errorAnswer(400, 'invalidParameter', 'Something else.'), 'bad-request'],
    ]
    for (const [status, body, kind] of cases) {
      const result = await failing(status, body)()
      expect(result.error, `${status} ${JSON.stringify(body)}`).toMatchObject({ kind, status })
      expect(result.items).toEqual([])
    }
    const other = await failing(400, errorAnswer(400, 'invalidParameter', 'Something else.'))()
    expect(other.error!.message).toBe('YouTube refused the request: Something else.')
  })

  it('says the channel is not there when YouTube returns none', async () => {
    for (const body of [{ items: [] }, channelAnswer({ id: 'UCsomeoneelsesomeoneelse' })]) {
      const result = await pull(answers(json(body)))
      expect(result.error).toMatchObject({ kind: 'channel-not-found', status: 200 })
    }
  })

  it('says the channel has no uploads when YouTube has no list of them', async () => {
    const api = answers(
      json(channelAnswer()),
      json(errorAnswer(404, 'playlistNotFound', 'The playlist cannot be found.'), 404)
    )
    expect((await pull(api)).error).toMatchObject({ kind: 'channel-not-found', status: 404 })
  })

  it('starts again from the newest upload after a cursor YouTube cannot continue from', async () => {
    const api = answers(
      json(channelAnswer()),
      json(errorAnswer(400, 'invalidPageToken', 'The page token is not valid.'), 400)
    )
    const result = await pull(api, { cursor: 'stale' })
    expect(result).toMatchObject({ cursor: null, error: { kind: 'bad-cursor', status: 400 } })
  })

  it('keeps what it read and the place to try again from when a later page fails', async () => {
    const api = answers(
      json(channelAnswer()),
      json(playlistAnswer([listed('a', 1)], 'p2')),
      json(videosAnswer(video('a', 1))),
      json(playlistAnswer([listed('b', 2)], 'p3')),
      json(errorAnswer(500, 'backendError', 'Backend Error'), 500),
      json(playlistAnswer([]))
    )
    const result = await pull(api)
    expect(result).toMatchObject({ pages: 1, cursor: 'p2', error: { kind: 'server' } })
    expect(result.items.map((i) => i.externalId)).toEqual([vid('a')])
  })

  it('tells a network failure and an answer that is not the API’s apart', async () => {
    expect((await pull(answers(new TypeError('fetch failed')))).error).toMatchObject({
      kind: 'network',
      status: null,
    })
    expect((await pull(answers(new Response('<html>', { status: 200 })))).error).toMatchObject({
      kind: 'bad-answer',
    })
    const api = answers(json(channelAnswer()), json({ items: 'nope' }))
    expect((await pull(api)).error).toMatchObject({ kind: 'bad-answer', status: 200 })
  })

  it('never puts the key in an error or a log, whatever YouTube says', async () => {
    const logged: unknown[] = []
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
      vi.spyOn(console, method).mockImplementation((...args) => void logged.push(...args))
    onTestFinished(() => {
      vi.restoreAllMocks()
    })
    const echo = `The key ${KEY} is not allowed here.`
    const bodies: [number, unknown][] = [
      [400, errorAnswer(400, 'invalidParameter', echo)],
      [403, errorAnswer(403, 'keyInvalid', echo)],
      [500, errorAnswer(500, 'backendError', echo)],
    ]
    for (const [status, body] of bodies) {
      const result = await pull(answers(json(body, status)))
      expect(JSON.stringify(result)).not.toContain(KEY)
    }
    const other = await pull(answers(json(errorAnswer(400, 'invalidParameter', echo), 400)))
    expect(other.error!.message).toBe(
      'YouTube refused the request: The key [key] is not allowed here.'
    )
    expect(JSON.stringify(logged)).not.toContain(KEY)
  })
})
