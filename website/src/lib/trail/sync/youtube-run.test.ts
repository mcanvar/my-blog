import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CHANNEL,
  channelAnswer,
  errorAnswer,
  playlistAnswer,
  SHORTS,
  UPLOADS,
  videoResource,
  videosAnswer,
} from '../../../test/youtube'
import type { TrailItem } from '../item'
import { NO_KEY } from '../sources/youtube/channel'
import {
  syncSource,
  YOUTUBE_READ_MS,
  type RunRecord,
  type StateStore,
  type SyncContext,
  type SyncLog,
  type SyncStore,
} from './run'
import { blankSourceState, settingsWrite, type SourceState, type YouTubeSettings } from './state'
import type { StoredRow } from './write'

/* One run of the sync for YouTube, against invented API answers and stores in memory. */

const NOW = new Date('2026-12-10T12:00:00.000Z')
const KEY = 'testkey'
const HOUR = 3_600_000
const settings: YouTubeSettings = {
  channelId: CHANNEL,
  handle: '@testperson',
  name: 'Test Person',
  cutoff: '2026-01-01T00:00:00.000Z',
  defaultLang: 'tr',
}
const connected = (change: Partial<SourceState<'youtube'>> = {}): SourceState<'youtube'> => ({
  ...blankSourceState('youtube'),
  enabled: true,
  settings,
  configuredAt: '2026-12-01T09:00:00.000Z',
  ...change,
})

/** Upload `n`, two hours older than upload `n - 1`; every third is a Short. */
const id = (n: number) => `upload${String(n).padStart(5, '0')}`
const published = (n: number) => new Date(Date.parse('2026-12-09T10:00:00Z') - n * 2 * HOUR)
const isShort = (n: number) => n % 3 === 0

/** The API for a channel with `count` uploads, pages of fifty, and its list of Shorts. */
function api(count: number, fail?: (url: URL) => Response | undefined, onAsk?: () => void) {
  const uploads = Array.from({ length: count }, (_, n) => n)
  const asked: { url: URL; key: string | null }[] = []
  const page = (list: number[], token: string | null) => {
    const start = token ? Number(token) : 0
    const slice = list.slice(start, start + 50)
    return playlistAnswer(
      slice.map((n) => [id(n), published(n).toISOString()]),
      start + 50 < list.length ? String(start + 50) : undefined
    )
  }
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    asked.push({ url, key: new Headers(init?.headers).get('x-goog-api-key') })
    onAsk?.()
    const failure = fail?.(url)
    if (failure) return failure
    const params = url.searchParams
    const json = (body: unknown) => new Response(JSON.stringify(body))
    if (url.pathname.endsWith('/channels')) return json(channelAnswer())
    if (url.pathname.endsWith('/playlistItems')) {
      const list = params.get('playlistId') === SHORTS ? uploads.filter(isShort) : uploads
      if (params.get('playlistId') !== SHORTS && params.get('playlistId') !== UPLOADS)
        throw new Error('Unknown list')
      return json(page(list, params.get('pageToken')))
    }
    const ids = params.get('id')!.split(',')
    return json(
      videosAnswer(
        ...uploads
          .filter((n) => ids.includes(id(n)))
          .map((n) =>
            videoResource({
              id: id(n),
              publishedAt: published(n).toISOString(),
              title: `Video ${n}`,
              ...(isShort(n) ? { duration: 'PT41S', player: [563, 1000] } : {}),
            })
          )
      )
    )
  })
  return { fetch: fetch as unknown as typeof globalThis.fetch, asked }
}

function memory(initial: SourceState) {
  const items = new Map<string, TrailItem>()
  let state = structuredClone(initial)
  const writes: string[] = []
  const store: SyncStore = {
    async read(ids) {
      const rows = new Map<string, StoredRow>()
      for (const id of ids) {
        const item = items.get(id)
        if (item)
          rows.set(id, {
            item: structuredClone(item),
            payload: structuredClone(item.entry.payload),
            updatedAt: item.updatedAt,
          })
      }
      return rows
    },
    async create(item) {
      if (items.has(item.id)) return false
      items.set(item.id, structuredClone(item))
      writes.push(`create ${item.id}`)
      return true
    },
    async update(id, { payload, syncedAt }, seen) {
      const item = items.get(id)
      if (!item || item.updatedAt !== seen) return false
      items.set(id, {
        ...item,
        entry: { ...item.entry, payload } as TrailItem['entry'],
        syncedAt,
        updatedAt: syncedAt,
      })
      writes.push(`update ${id}`)
      return true
    },
  }
  const states: StateStore = {
    async read() {
      return structuredClone(state)
    },
    async record(_source, run: RunRecord, seen) {
      const { cursor, backfilledTo, ...report } = run
      const placed = state.cursor === seen.cursor && state.configuredAt === seen.configuredAt
      state = { ...state, ...report, ...(placed ? { cursor, backfilledTo } : {}) }
    },
  }
  return {
    items,
    writes,
    store,
    states,
    get state() {
      return state
    },
  }
}

function context(
  db: ReturnType<typeof memory>,
  fetch: typeof globalThis.fetch,
  key: string | null = KEY
) {
  const log = vi.fn<SyncLog>()
  const ctx: SyncContext = {
    items: db.store,
    states: db.states,
    fetch,
    now: () => NOW,
    log,
    limits: { pauseMs: 0 },
    secrets: { youtube: key },
  }
  return { ctx, log }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('a YouTube sync run', () => {
  it('asks nothing without a key, and records that none is set', async () => {
    for (const key of [null, '']) {
      const db = memory(connected({ cursor: 'p2' }))
      const youtube = api(5)
      const { ctx, log } = context(db, youtube.fetch, key)
      const outcome = await syncSource('youtube', 'manual', ctx)
      expect(outcome).toEqual({ source: 'youtube', ran: false, result: null, error: NO_KEY })
      expect(youtube.asked).toEqual([])
      expect(db.items.size).toBe(0)
      expect(db.state).toMatchObject({
        lastRunAt: NOW.toISOString(),
        lastError: NO_KEY,
        cursor: 'p2',
        lastResult: { trigger: 'manual', new: 0, pages: 0 },
      })
      expect(log).toHaveBeenCalledWith({
        outcome: 'sync_error',
        from: 'youtube',
        kind: 'no-key',
        status: null,
      })
    }
  })

  it('stores what is new as pending, says what it cost, and writes nothing the second time', async () => {
    const db = memory(connected())
    const youtube = api(30)
    const first = await syncSource('youtube', 'schedule', context(db, youtube.fetch).ctx)
    expect(first).toMatchObject({
      ran: true,
      error: null,
      result: { new: 30, unchanged: 0, pages: 1, caughtUp: true, quota: 4, skipped: {} },
    })
    expect(youtube.asked.map(({ url }) => url.pathname.split('/').pop())).toEqual([
      'channels',
      'playlistItems',
      'videos',
      'playlistItems',
    ])
    for (const item of db.items.values()) {
      expect(item).toMatchObject({ status: 'PENDING', locales: ['tr'], approvedAt: null })
      expect(item.copies).toBeUndefined()
    }
    expect(db.items.get(`youtube:${id(3)}`)?.entry).toMatchObject({ payload: { kind: 'short' } })
    expect(db.items.get(`youtube:${id(4)}`)?.entry).toMatchObject({ payload: { kind: 'video' } })
    expect(db.state).toMatchObject({ cursor: null, backfilledTo: settings.cutoff, lastError: null })

    db.writes.length = 0
    const second = await syncSource('youtube', 'schedule', context(db, api(30).fetch).ctx)
    expect(second.result).toMatchObject({ new: 0, updated: 0, unchanged: 30, quota: 4 })
    expect(db.writes).toEqual([])
  })

  it('continues a longer history over later runs, then reads only the newest uploads', async () => {
    const db = memory(connected())
    const first = await syncSource('youtube', 'schedule', context(db, api(160).fetch).ctx)
    // Two pages of fifty, and three of the Shorts list (150 Shorts back) at most.
    expect(first.result).toMatchObject({ new: 100, pages: 2, caughtUp: false })
    expect(first.result!.quota).toBeLessThanOrEqual(1 + 2 * 2 + 3)
    expect(db.state.cursor).toBe('100')
    // Later runs read the newest page, then a page from where the last one stopped.
    const tokens = (youtube: ReturnType<typeof api>) =>
      youtube.asked
        .filter(({ url }) => url.searchParams.get('playlistId') === UPLOADS)
        .map(({ url }) => url.searchParams.get('pageToken'))
    const youtube = api(160)
    const second = await syncSource('youtube', 'schedule', context(db, youtube.fetch).ctx)
    expect(second.result).toMatchObject({ new: 50, unchanged: 50, caughtUp: false })
    expect(second.result!.quota).toBeLessThanOrEqual(2 * (1 + 2 + 3))
    expect(tokens(youtube)).toEqual([null, '100'])
    expect(db.state.cursor).toBe('150')
    const third = await syncSource('youtube', 'schedule', context(db, api(160).fetch).ctx)
    expect(third.result).toMatchObject({ new: 10, caughtUp: true })
    expect(db.state).toMatchObject({ cursor: null, backfilledTo: settings.cutoff })
    const newest = api(160)
    const fourth = await syncSource('youtube', 'schedule', context(db, newest.fetch).ctx)
    expect(fourth.result).toMatchObject({ new: 0, pages: 2, caughtUp: true })
    expect(tokens(newest)).toEqual([null, '50'])
    expect(db.state.cursor).toBeNull()
    expect(db.items.size).toBe(160)
  })

  it('stops asking when its time is up, keeps what it read, and continues there', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    const db = memory(connected())
    // Every answer takes seven seconds: the third is the last one the run has time for.
    const slow = api(80, undefined, () => vi.setSystemTime(Date.now() + 7_000))
    const outcome = await syncSource('youtube', 'manual', context(db, slow.fetch).ctx)
    expect(slow.asked).toHaveLength(Math.floor(YOUTUBE_READ_MS / 7_000) + 1)
    expect(outcome).toMatchObject({ error: null, result: { new: 50, pages: 1, caughtUp: false } })
    // The Shorts list was not reached: the rule told them apart.
    expect(outcome.result!.notes).toMatchObject({ 'kind-by-rule': 50 })
    expect(db.state.cursor).toBe('50')
  })

  it('records an API error and changes no item', async () => {
    const db = memory(connected())
    await syncSource('youtube', 'schedule', context(db, api(3).fetch).ctx)
    const before = structuredClone([...db.items.values()])
    const quota = api(
      3,
      () =>
        new Response(
          JSON.stringify(
            errorAnswer(
              403,
              'quotaExceeded',
              'The request cannot be completed because you have exceeded your quota.'
            )
          ),
          { status: 403 }
        )
    )
    const { ctx, log } = context(db, quota.fetch)
    const outcome = await syncSource('youtube', 'schedule', ctx)
    expect(outcome.error).toBe(
      'The YouTube API key has used up its quota for today. Runs work again after midnight Pacific Time.'
    )
    expect(db.state.lastError).toBe(outcome.error)
    expect([...db.items.values()]).toEqual(before)
    expect(log).toHaveBeenCalledWith({
      outcome: 'sync_error',
      from: 'youtube',
      kind: 'quota',
      status: 403,
    })
  })

  it('never puts the key in an item, the source’s state, a result or a log', async () => {
    const db = memory(connected())
    const echo = api(3, (url) =>
      url.pathname.endsWith('/videos')
        ? new Response(
            JSON.stringify(errorAnswer(400, 'badRequest', `Bad value near ${KEY} in the request`)),
            { status: 400 }
          )
        : undefined
    )
    const { ctx, log } = context(db, echo.fetch)
    const outcome = await syncSource('youtube', 'manual', ctx)
    expect(outcome.error).toMatch(/^YouTube refused the request: Bad value near \[key\]/)
    expect(echo.asked.every(({ key, url }) => key === KEY && !url.href.includes(KEY))).toBe(true)
    await syncSource('youtube', 'manual', context(db, api(3).fetch).ctx)
    for (const value of [outcome, db.state, [...db.items.values()], log.mock.calls])
      expect(JSON.stringify(value)).not.toContain(KEY)
  })
})

describe('the YouTube source’s place', () => {
  it('starts over at the newest upload when another channel is connected, and stays otherwise', () => {
    const existing = connected({ cursor: '50', backfilledTo: settings.cutoff })
    expect(
      settingsWrite(existing, { enabled: true, settings: { ...settings, cutoff: null } }, NOW)
    ).toEqual({
      enabled: true,
      settings: { ...settings, cutoff: null },
      configuredAt: NOW.toISOString(),
    })
    const other = { ...settings, channelId: 'UCotherchannelotherchann' }
    expect(settingsWrite(existing, { enabled: true, settings: other }, NOW)).toMatchObject({
      cursor: null,
      backfilledTo: null,
    })
  })
})
