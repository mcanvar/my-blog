import { describe, expect, it, vi } from 'vitest'
import { CHANNEL, channelAnswer, errorAnswer, OTHER_CHANNEL } from '../../../../test/youtube'
import { lookUpChannel, NO_KEY, readChannelQuery } from './channel'

const KEY = 'testkey'
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function api(reply: Response | Error = json(channelAnswer())) {
  const asked: { url: URL; headers: Headers }[] = []
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    asked.push({ url: new URL(String(url)), headers: new Headers(init?.headers) })
    if (reply instanceof Error) throw reply
    return reply
  })
  return { fetch: fetch as unknown as typeof globalThis.fetch, asked }
}

describe('what the owner may type for his channel', () => {
  it('is its id, its handle with or without the @, or its address on YouTube', () => {
    for (const [typed, query] of [
      [CHANNEL, { id: CHANNEL }],
      [`  ${CHANNEL} `, { id: CHANNEL }],
      ['@mcanvar', { handle: 'mcanvar' }],
      ['mcanvar', { handle: 'mcanvar' }],
      ['mevlut.canvar-1_x', { handle: 'mevlut.canvar-1_x' }],
      ['https://www.youtube.com/@mcanvar', { handle: 'mcanvar' }],
      ['https://youtube.com/@mcanvar/shorts', { handle: 'mcanvar' }],
      ['http://m.youtube.com/@mcanvar?si=abc', { handle: 'mcanvar' }],
      ['www.youtube.com/@mcanvar/videos', { handle: 'mcanvar' }],
      ['https://www.youtube.com/@%C3%A7ay', { handle: 'çay' }],
      [`https://www.youtube.com/channel/${CHANNEL}`, { id: CHANNEL }],
      [`youtube.com/channel/${CHANNEL}/featured`, { id: CHANNEL }],
    ] as const) {
      expect(readChannelQuery(typed), typed).toEqual(query)
    }
  })

  it('is nothing else: other sites, other kinds of address, odd handles, junk', () => {
    for (const typed of [
      '',
      '   ',
      '@',
      'ab',
      'a'.repeat(31),
      'guest-access-check-does-not-exist',
      'has space',
      'name/../x',
      'https://evil.example/@mcanvar',
      'https://www.youtube.com.evil.example/@mcanvar',
      'https://music.youtube.com/@mcanvar',
      'https://studio.youtube.com/channel/UCtestchanneltestchannel',
      'https://www.youtube.com/c/mcanvar',
      'https://www.youtube.com/user/mcanvar',
      'https://www.youtube.com/watch?v=abcdefghijk',
      'https://www.youtube.com/channel/UCshort',
      'https://www.youtube.com/@%E0%A4%A',
      `https://www.youtube.com/@${'a'.repeat(31)}`,
      'x'.repeat(301),
      42,
      null,
    ]) {
      expect(readChannelQuery(typed), String(typed)).toBeNull()
    }
  })
})

describe('looking a channel up', () => {
  it('asks YouTube once, by handle or by id, with the key in a header only', async () => {
    const byHandle = api()
    const found = await lookUpChannel({
      query: 'https://www.youtube.com/@testperson',
      fetch: byHandle.fetch,
      secret: KEY,
    })
    expect(found).toEqual({
      ok: true,
      channel: { channelId: CHANNEL, handle: '@testperson', name: 'Test Person' },
    })
    expect(byHandle.asked).toHaveLength(1)
    const { url, headers } = byHandle.asked[0]!
    expect(url.origin + url.pathname).toBe('https://www.googleapis.com/youtube/v3/channels')
    expect(Object.fromEntries(url.searchParams)).toEqual({
      part: 'snippet,contentDetails',
      forHandle: '@testperson',
      maxResults: '1',
    })
    expect(headers.get('x-goog-api-key')).toBe(KEY)
    expect(url.href).not.toContain(KEY)

    const byId = api()
    await lookUpChannel({ query: CHANNEL, fetch: byId.fetch, secret: KEY })
    expect(byId.asked[0]!.url.searchParams.get('id')).toBe(CHANNEL)
  })

  it('asks nothing without a key, or for what is not a channel', async () => {
    for (const secret of [null, undefined, '']) {
      const none = api()
      expect(await lookUpChannel({ query: '@testperson', fetch: none.fetch, secret })).toEqual({
        ok: false,
        reason: 'no-key',
        error: NO_KEY,
      })
      expect(none.asked).toEqual([])
    }
    const junk = api()
    expect(
      await lookUpChannel({
        query: 'guest-access-check-does-not-exist',
        fetch: junk.fetch,
        secret: KEY,
      })
    ).toMatchObject({ ok: false, reason: 'input' })
    expect(junk.asked).toEqual([])
  })

  it('says when YouTube has no such channel, or another one than asked for', async () => {
    const empty = api(json({ kind: 'youtube#channelListResponse', pageInfo: { totalResults: 0 } }))
    const other = api(json(channelAnswer({ id: OTHER_CHANNEL })))
    const missing = api(json(errorAnswer(404, 'channelNotFound', 'Channel not found.'), 404))
    for (const [query, { fetch }] of [
      ['@nobody', empty],
      [CHANNEL, other],
      ['@nobody', missing],
    ] as const) {
      expect(await lookUpChannel({ query, fetch, secret: KEY })).toEqual({
        ok: false,
        reason: 'not-found',
        error: 'YouTube has no channel at this address.',
      })
    }
  })

  it('names each failure in words the owner can act on, never with the key', async () => {
    const cases: [Response | Error, RegExp][] = [
      [
        json(
          errorAnswer(400, 'badRequest', 'API key not valid. Please pass a valid API key.'),
          400
        ),
        /^YouTube did not accept the API key/,
      ],
      [json(errorAnswer(403, 'quotaExceeded', 'Quota exceeded.'), 403), /used up its quota/],
      [json({ error: { code: 500, message: 'x' } }, 500), /had a problem answering/],
      [
        json(errorAnswer(400, 'invalid', `Bad value ${KEY}`), 400),
        /^YouTube refused the request: Bad value \[key\]$/,
      ],
      [json('nonsense'), /not what the API documents/],
      [Object.assign(new Error('slow'), { name: 'TimeoutError' }), /did not answer in time/],
      [new TypeError('fetch failed'), /could not be reached/],
    ]
    for (const [reply, message] of cases) {
      const result = await lookUpChannel({
        query: '@testperson',
        fetch: api(reply).fetch,
        secret: KEY,
      })
      expect(result).toMatchObject({
        ok: false,
        reason: 'failed',
        error: expect.stringMatching(message),
      })
      expect(JSON.stringify(result)).not.toContain(KEY)
    }
  })
})
