import { describe, expect, it, vi } from 'vitest'
import { embed, feedItem, OWNER, repost } from '../../../test/bluesky'
import type { StoredBlueskyPayload } from '../entry'
import type { TrailItem } from '../item'
import {
  covers,
  syncSource,
  type RunRecord,
  type StateStore,
  type SyncContext,
  type SyncLog,
  type SyncStore,
} from './run'
import { blankSourceState, settingsWrite, type BlueskySettings, type SourceState } from './state'
import type { StoredRow } from './write'

const NOW = new Date('2026-12-10T12:00:00.000Z')
const NEWEST = Date.parse('2026-12-05T10:00:00.000Z')
const HOUR = 3_600_000
const CUTOFF = '2026-11-01T00:00:00.000Z'

const settings: BlueskySettings = {
  did: OWNER,
  handle: 'owner.example.com',
  name: 'Owner Person',
  cutoff: CUTOFF,
  defaultLang: 'tr',
}
const connected = (change: Partial<SourceState> = {}): SourceState => ({
  ...blankSourceState('bluesky'),
  enabled: true,
  settings,
  configuredAt: '2026-12-01T09:00:00.000Z',
  ...change,
})

const rkey = (n: number) => `3mrun${String(n).padStart(8, '0')}`
const createdAt = (n: number) => new Date(NEWEST - n * HOUR * 2).toISOString()
/** Post `n` of the feed, two hours older than post `n - 1`; every tenth is a repost. */
function post(n: number, extra: Parameters<typeof feedItem>[0] | object = {}) {
  if (n % 10 === 9) return repost(`3mrepost${String(n).padStart(5, '0')}`, createdAt(n))
  return feedItem({ rkey: rkey(n), createdAt: createdAt(n), text: `Not ${n}. #günlük`, ...extra })
}

type Reply = Response | Error | undefined

/** The author feed as the public API serves it: pages of a hundred, a time as the cursor. */
function feedApi(
  feed: () => Record<string, unknown>[],
  fail?: (request: number, url: URL) => Reply
) {
  let requests = 0
  const time = (item: Record<string, unknown>) => {
    const reason = item.reason as { indexedAt: string } | undefined
    return Date.parse(
      reason?.indexedAt ?? (item.post as { record: { createdAt: string } }).record.createdAt
    )
  }
  const fetch = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input))
    const failure = fail?.(++requests, url)
    if (failure instanceof Error) throw failure
    if (failure) return failure
    const cursor = url.searchParams.get('cursor')
    const all = feed()
    const after = cursor ? all.filter((item) => time(item) < Date.parse(cursor)) : all
    const page = after.slice(0, 100)
    const more = after.length > page.length
    return new Response(
      JSON.stringify({
        feed: page,
        ...(more ? { cursor: new Date(time(page.at(-1)!)).toISOString() } : {}),
      })
    )
  })
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls: fetch }
}

/** The stores in memory, with the same conditional writes as the table. */
function memory(initial: SourceState) {
  const items = new Map<string, TrailItem>()
  let state = structuredClone(initial)
  const writes: string[] = []
  const hooks: {
    beforeUpdate?: (id: string) => void
    create?: (id: string) => void
    beforeRecord?: () => void
  } = {}
  const yieldOnce = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
  const items_: SyncStore = {
    async read(ids) {
      await yieldOnce()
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
      await yieldOnce()
      hooks.create?.(item.id)
      if (items.has(item.id)) return false
      items.set(item.id, structuredClone(item))
      writes.push(`create ${item.id}`)
      return true
    },
    async update(id, { payload, syncedAt }, seen) {
      await yieldOnce()
      hooks.beforeUpdate?.(id)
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
      hooks.beforeRecord?.()
      const { cursor, backfilledTo, ...report } = run
      const placed = state.cursor === seen.cursor && state.configuredAt === seen.configuredAt
      state = { ...state, ...report, ...(placed ? { cursor, backfilledTo } : {}) }
    },
  }
  return {
    items,
    writes,
    hooks,
    store: items_,
    states,
    get state() {
      return state
    },
    set state(next: SourceState) {
      state = next
    },
  }
}

function context(db: ReturnType<typeof memory>, fetch: typeof globalThis.fetch, now = NOW) {
  const log = vi.fn<SyncLog>()
  const ctx: SyncContext = {
    items: db.store,
    states: db.states,
    fetch,
    now: () => now,
    log,
    limits: { pauseMs: 0 },
  }
  return { ctx, log }
}

const ownPosts = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => from + i).filter((n) => n % 10 !== 9)

describe('a sync run', () => {
  it('stores what is new as pending, records the run, and reads only down to the cut-off', async () => {
    // 150 feed items since the cut-off (15 of them reposts), then older ones.
    const feed = () => Array.from({ length: 400 }, (_, n) => post(n))
    const cutoff = createdAt(149)
    const db = memory(connected({ settings: { ...settings, cutoff } }))
    const api = feedApi(feed)
    const { ctx } = context(db, api.fetch)
    const outcome = await syncSource('bluesky', 'manual', ctx)

    expect(outcome).toMatchObject({ ran: true, error: null })
    expect(outcome.result).toMatchObject({
      trigger: 'manual',
      ranAt: NOW.toISOString(),
      new: 135,
      updated: 0,
      unchanged: 0,
      failed: 0,
      skipped: { repost: 20, 'before-cutoff': 45 },
      pages: 2,
      caughtUp: true,
    })
    expect(api.calls).toHaveBeenCalledTimes(2)
    expect([...db.items.keys()].sort()).toEqual(
      ownPosts(0, 150)
        .map((n) => `bluesky:${rkey(n)}`)
        .sort()
    )
    for (const item of db.items.values()) {
      expect(item).toMatchObject({ status: 'PENDING', locales: ['tr'], approvedAt: null })
      expect(item.copies).toBeUndefined()
    }
    expect(db.state).toMatchObject({
      lastRunAt: NOW.toISOString(),
      lastError: null,
      cursor: null,
      backfilledTo: cutoff,
      lastResult: { new: 135 },
    })
  })

  it('writes nothing on a second run over the same posts, and leaves updatedAt alone', async () => {
    const feed = () => Array.from({ length: 120 }, (_, n) => post(n))
    const db = memory(connected())
    await syncSource('bluesky', 'schedule', context(db, feedApi(feed).fetch).ctx)
    const before = structuredClone([...db.items.values()])
    db.writes.length = 0

    const later = new Date(NOW.getTime() + HOUR)
    const { ctx } = context(db, feedApi(feed).fetch, later)
    const outcome = await syncSource('bluesky', 'schedule', ctx)
    expect(outcome.result).toMatchObject({ new: 0, updated: 0, unchanged: 108, failed: 0 })
    expect(db.writes).toEqual([])
    expect([...db.items.values()]).toEqual(before)
    expect(db.state.lastRunAt).toBe(later.toISOString())
  })

  it('updates what Bluesky changed and nothing the owner decided', async () => {
    let likes = 0
    const feed = () => [post(0, { counts: { likeCount: likes } }), post(1)]
    const db = memory(connected())
    await syncSource('bluesky', 'schedule', context(db, feedApi(feed).fetch).ctx)
    const id = `bluesky:${rkey(0)}`
    const owned = {
      status: 'APPROVED' as const,
      locales: ['tr' as const, 'en' as const],
      approvedAt: '2026-12-06T08:00:00.000Z',
      updatedAt: '2026-12-06T08:00:00.000Z',
    }
    db.items.set(id, { ...db.items.get(id)!, ...owned })
    likes = 3
    db.writes.length = 0
    const outcome = await syncSource('bluesky', 'schedule', context(db, feedApi(feed).fetch).ctx)
    expect(outcome.result).toMatchObject({ updated: 1, unchanged: 1 })
    expect(db.writes).toEqual([`update ${id}`])
    const item = db.items.get(id)!
    expect(item).toMatchObject({
      ...owned,
      updatedAt: NOW.toISOString(),
      syncedAt: NOW.toISOString(),
    })
    expect((item.entry.payload as StoredBlueskyPayload).stats.likes).toBe(3)
  })

  it('continues from where it stopped when the cut-off moved back, and never loops', async () => {
    // 450 feed items since the cut-off: more than one run reads.
    let newest = 0
    const feed = () => Array.from({ length: 460 }, (_, n) => post(n + newest))
    const cutoff = createdAt(449)
    const db = memory(connected({ settings: { ...settings, cutoff } }))

    const first = await syncSource('bluesky', 'schedule', context(db, feedApi(feed).fetch).ctx)
    expect(first.result).toMatchObject({ new: 270, pages: 3, caughtUp: false })
    expect(db.state.cursor).toBe(createdAt(299))
    expect(db.state.backfilledTo).toBeNull()

    // Ten new posts arrive while the older ones are still being read: the newest page has them.
    newest = -10
    const api = feedApi(feed)
    const second = await syncSource('bluesky', 'schedule', context(db, api.fetch).ctx)
    expect(
      api.calls.mock.calls.map(([url]) => new URL(String(url)).searchParams.get('cursor'))
    ).toEqual([null, createdAt(299), new Date(Date.parse(createdAt(399))).toISOString()])
    expect(second.result).toMatchObject({ new: 10 + 135, caughtUp: true, pages: 3 })
    expect(db.state).toMatchObject({ cursor: null, backfilledTo: cutoff })
    expect(db.items.size).toBe(ownPosts(-10, 450).length)

    // Down at the cut-off: later runs read the newest pages and keep no cursor.
    for (let run = 0; run < 2; run++) {
      const api = feedApi(feed)
      const later = await syncSource('bluesky', 'schedule', context(db, api.fetch).ctx)
      expect(api.calls).toHaveBeenCalledTimes(3)
      expect(later.result).toMatchObject({ new: 0, updated: 0, caughtUp: true })
      expect(db.state).toMatchObject({ cursor: null, backfilledTo: cutoff })
    }
  })

  it('counts a thread from the newest page when the older pages read it again', async () => {
    // A thread whose first post is post 5, with posts 3 and 4 after it and no count from the API.
    const thread = (n: number) =>
      post(n, {
        reply: {
          parent: `at://${OWNER}/app.bsky.feed.post/${rkey(n + 1)}`,
          root: `at://${OWNER}/app.bsky.feed.post/${rkey(5)}`,
        },
      })
    const feed = () => [post(0), post(1), post(2), thread(3), thread(4), post(5), post(6)]
    // A run stopped inside the newest page: the next one reads that page and continues after it.
    const db = memory(connected({ cursor: createdAt(2) }))
    await syncSource('bluesky', 'schedule', context(db, feedApi(feed).fetch).ctx)
    const root = db.items.get(`bluesky:${rkey(5)}`)!
    expect((root.entry.payload as StoredBlueskyPayload).threadMore).toBe(2)
  })

  it('keeps the place in the feed when Bluesky fails, and continues from it later', async () => {
    const feed = () => Array.from({ length: 460 }, (_, n) => post(n))
    const db = memory(connected({ settings: { ...settings, cutoff: createdAt(449) } }))
    await syncSource('bluesky', 'schedule', context(db, feedApi(feed).fetch).ctx)
    expect(db.state.cursor).toBe(createdAt(299))

    // The newest page comes, the first older one does not.
    const failing = feedApi(feed, (n) =>
      n === 2 ? new Response('{}', { status: 502 }) : undefined
    )
    const second = await syncSource('bluesky', 'schedule', context(db, failing.fetch).ctx)
    expect(second.error).toBe('Bluesky had a problem answering. The next run tries again.')
    expect(second.result).toMatchObject({ new: 0, unchanged: 90, caughtUp: false })
    expect(db.state).toMatchObject({ cursor: createdAt(299), lastError: second.error })

    const third = await syncSource('bluesky', 'schedule', context(db, feedApi(feed).fetch).ctx)
    expect(third).toMatchObject({ error: null, result: { new: 135, caughtUp: true } })
    expect(db.state).toMatchObject({ cursor: null, lastError: null })
  })

  for (const [what, reply, message] of [
    [
      'an error answer',
      new Response('{"error":"InternalServerError"}', { status: 500 }),
      'Bluesky had a problem answering. The next run tries again.',
    ],
    [
      'no answer in time',
      Object.assign(new Error('timed out'), { name: 'TimeoutError' }),
      'Bluesky did not answer in time. The next run tries again.',
    ],
    [
      'an unknown account',
      new Response('{"error":"InvalidRequest","message":"Profile not found"}', { status: 400 }),
      'Bluesky has no account with this DID. Check the DID in the source’s settings.',
    ],
  ] as const) {
    it(`records ${what} as the last error and changes no item`, async () => {
      const db = memory(connected())
      await syncSource('bluesky', 'schedule', context(db, feedApi(() => [post(0)]).fetch).ctx)
      const before = structuredClone([...db.items.values()])
      const { ctx, log } = context(
        db,
        feedApi(
          () => [post(0)],
          () => (reply instanceof Response ? reply.clone() : reply)
        ).fetch
      )
      const outcome = await syncSource('bluesky', 'schedule', ctx)
      expect(outcome).toMatchObject({ ran: true, error: message, result: { new: 0, pages: 0 } })
      expect(db.state.lastError).toBe(message)
      expect([...db.items.values()]).toEqual(before)
      expect(log).toHaveBeenCalledWith(
        expect.objectContaining({ outcome: 'sync_error', from: 'bluesky' })
      )
    })
  }

  it('reports a post it cannot read, stores the others, and logs ids and reasons only', async () => {
    const secret = 'Gizli bir cümle'
    const feed = () => [
      post(0, { text: `${secret} 1` }),
      post(1, { text: `${secret} 2`, embed: { $type: 'app.bsky.embed.poll#view' } }),
      post(2, { text: `${secret} 3`, embed: embed.images({ name: 'a' }) }),
    ]
    const db = memory(connected())
    const { ctx, log } = context(db, feedApi(feed).fetch)
    const outcome = await syncSource('bluesky', 'manual', ctx)
    expect(outcome.result).toMatchObject({ new: 2, unreadable: 1 })
    expect(outcome.result!.unreadablePosts).toEqual([
      {
        uri: `at://${OWNER}/app.bsky.feed.post/${rkey(1)}`,
        reason: 'Its embed (app.bsky.embed.poll#view) is not one the card shows',
      },
    ])
    expect(JSON.stringify(log.mock.calls)).not.toContain(secret)
    expect(JSON.stringify(db.state.lastResult)).not.toContain(secret)
  })

  it('keeps its place when it could not write everything it read', async () => {
    const feed = () => Array.from({ length: 460 }, (_, n) => post(n))
    const db = memory(connected({ settings: { ...settings, cutoff: createdAt(449) } }))
    db.hooks.create = (id) => {
      if (id === `bluesky:${rkey(205)}`)
        throw Object.assign(new Error('x'), { name: 'ProvisionedThroughputExceededException' })
    }
    const { ctx, log } = context(db, feedApi(feed).fetch)
    const outcome = await syncSource('bluesky', 'schedule', ctx)
    expect(outcome.result).toMatchObject({ new: 269, failed: 1, caughtUp: false })
    expect(outcome.error).toMatch(/did not answer while saving/)
    expect(db.state.cursor).toBeNull()
    expect(log).toHaveBeenCalledWith({
      outcome: 'item_write_failed',
      from: 'bluesky',
      id: `bluesky:${rkey(205)}`,
      error: 'ProvisionedThroughputExceededException',
    })
    db.hooks.create = undefined
    const again = await syncSource('bluesky', 'schedule', context(db, feedApi(feed).fetch).ctx)
    expect(again.result).toMatchObject({ new: 1, unchanged: 269, caughtUp: false })
    expect(db.state.cursor).toBe(createdAt(299))
  })

  it('decides again on what is stored when the owner changes an item while it runs', async () => {
    let likes = 0
    const feed = () => [post(0, { counts: { likeCount: likes } })]
    const db = memory(connected())
    await syncSource('bluesky', 'schedule', context(db, feedApi(feed).fetch).ctx)
    const id = `bluesky:${rkey(0)}`
    likes = 7
    db.hooks.beforeUpdate = () => {
      db.hooks.beforeUpdate = undefined
      const item = db.items.get(id)!
      db.items.set(id, { ...item, status: 'HIDDEN', updatedAt: '2026-12-10T11:59:59.000Z' })
    }
    const outcome = await syncSource('bluesky', 'schedule', context(db, feedApi(feed).fetch).ctx)
    expect(outcome.result).toMatchObject({ updated: 1, failed: 0 })
    expect(db.items.get(id)).toMatchObject({
      status: 'HIDDEN',
      entry: { payload: { stats: { likes: 7 } } },
    })
  })

  it('runs safely next to another run: every item once, and the place moved once', async () => {
    const feed = () => Array.from({ length: 460 }, (_, n) => post(n))
    const db = memory(connected({ settings: { ...settings, cutoff: createdAt(449) } }))
    const [a, b] = await Promise.all([
      syncSource('bluesky', 'schedule', context(db, feedApi(feed).fetch).ctx),
      syncSource('bluesky', 'manual', context(db, feedApi(feed).fetch).ctx),
    ])
    expect(a.result!.new + b.result!.new).toBe(270)
    expect(a.result!.failed + b.result!.failed).toBe(0)
    expect(db.writes.filter((w) => w.startsWith('create'))).toHaveLength(270)
    expect(db.items.size).toBe(270)
    expect(db.state.cursor).toBe(createdAt(299))
  })

  it('does not undo a place another run or a new account moved while it ran', async () => {
    const feed = () => Array.from({ length: 460 }, (_, n) => post(n))
    const db = memory(connected({ settings: { ...settings, cutoff: createdAt(449) } }))
    db.hooks.beforeRecord = () => {
      db.state = { ...db.state, cursor: '2026-01-01T00:00:00.000Z' }
    }
    await syncSource('bluesky', 'schedule', context(db, feedApi(feed).fetch).ctx)
    expect(db.state).toMatchObject({
      cursor: '2026-01-01T00:00:00.000Z',
      lastRunAt: NOW.toISOString(),
    })

    const fresh = memory(connected({ settings: { ...settings, cutoff: createdAt(449) } }))
    fresh.hooks.beforeRecord = () => {
      fresh.state = { ...fresh.state, configuredAt: '2026-12-10T11:00:00.000Z' }
    }
    await syncSource('bluesky', 'schedule', context(fresh, feedApi(feed).fetch).ctx)
    expect(fresh.state).toMatchObject({ cursor: null, lastResult: { new: 270 } })
  })

  it('reads nothing for a source that is not connected or is off', async () => {
    for (const [state, error] of [
      [blankSourceState('bluesky'), /not connected/],
      [connected({ enabled: false }), /Syncing is off/],
    ] as const) {
      const db = memory(state)
      const api = feedApi(() => [post(0)])
      const outcome = await syncSource('bluesky', 'schedule', context(db, api.fetch).ctx)
      expect(outcome).toMatchObject({
        ran: false,
        result: null,
        error: expect.stringMatching(error),
      })
      expect(api.calls).not.toHaveBeenCalled()
      expect(db.state.lastRunAt).toBeNull()
    }
  })
})

describe('the place in the feed', () => {
  it('knows when a read down to one cut-off covers another', () => {
    expect(covers('all', null)).toBe(true)
    expect(covers('all', CUTOFF)).toBe(true)
    expect(covers(null, CUTOFF)).toBe(false)
    expect(covers(CUTOFF, null)).toBe(false)
    expect(covers('2025-08-04T00:00:00.000Z', CUTOFF)).toBe(true)
    expect(covers(CUTOFF, '2025-08-04T00:00:00.000Z')).toBe(false)
  })

  it('starts over at the newest post when another account is connected', () => {
    const existing = connected({ cursor: createdAt(10), backfilledTo: CUTOFF })
    const same = settingsWrite(
      existing,
      { enabled: false, settings: { ...settings, cutoff: null } },
      NOW
    )
    expect(same).toEqual({
      enabled: false,
      settings: { ...settings, cutoff: null },
      configuredAt: NOW.toISOString(),
    })
    const other = { ...settings, did: 'did:plc:anotheraccountanotherac2' }
    expect(settingsWrite(existing, { enabled: true, settings: other }, NOW)).toMatchObject({
      cursor: null,
      backfilledTo: null,
    })
    expect(settingsWrite(null, { enabled: true, settings }, NOW)).toMatchObject({ cursor: null })
  })
})
