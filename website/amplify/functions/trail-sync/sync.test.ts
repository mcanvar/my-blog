import { BatchGetCommand, GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { describe, expect, it, vi } from 'vitest'
import { readJson, toTrailItem } from '../../../src/lib/data/mappers'
import { at, cid, embed, feedItem, OWNER, type PostOptions } from '../../../src/test/bluesky'
import { fakeTables, type FakeTables, type Row } from '../../../src/test/fake-table'
import type { SyncLog } from '../../../src/lib/trail/sync'
import { toPublicTrailItem } from '../public-reader/queries'
import { handleSyncEvent, type SyncRun } from './events'
import { dynamoStores, type Send } from './store'

/*
 * The handler as the Lambda runs it, against a table in memory that keeps DynamoDB's rules for
 * the conditions and updates it writes. Bluesky is a stub.
 */

const TABLES = { externalItem: 'ExternalItem-test', sourceState: 'SourceState-test' }
const NOW = new Date('2026-12-10T12:00:00.000Z')
const CONFIGURED = '2026-12-09T08:00:00.000Z'

/** `DynamoDBDocumentClient.send`, against the fake (undefined values dropped, as it marshals). */
function documents(fake: FakeTables): Send {
  const clean = (row: Row) =>
    Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined))
  return async (command) => {
    if (command instanceof GetCommand) {
      return { Item: fake.get(command.input.TableName!, command.input.Key!.id as string) }
    }
    if (command instanceof BatchGetCommand) {
      const [table, request] = Object.entries(command.input.RequestItems!)[0]!
      const ids = request.Keys!.map((key: Record<string, unknown>) => key.id as string)
      return { Responses: { [table]: fake.batchGet(table, ids) }, UnprocessedKeys: {} }
    }
    if (command instanceof PutCommand) {
      fake.put({ ...command.input, Item: clean(command.input.Item!) } as never)
      return {}
    }
    if (command instanceof UpdateCommand) {
      fake.update(command.input as never)
      return {}
    }
    throw new Error('Unexpected command')
  }
}

const rkey = (n: number) => `3msync${String(n).padStart(7, '0')}`
function post(n: number, extra: Partial<PostOptions> = {}) {
  return feedItem({
    rkey: rkey(n),
    createdAt: new Date(Date.parse('2026-12-08T10:00:00.000Z') - n * 3_600_000).toISOString(),
    text: `Not ${n}.`,
    ...extra,
  })
}

function bluesky(feed: () => unknown[], fail?: () => Response | Error) {
  const fetch = vi.fn(async () => {
    const failure = fail?.()
    if (failure instanceof Error) throw failure
    return failure ?? new Response(JSON.stringify({ feed: feed() }))
  })
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls: fetch }
}

/** The source as the admin's API stores it: AppSync keeps a JSON field as a map. */
function connect(fake: FakeTables, config: 'map' | 'text' = 'map') {
  const settings = {
    did: OWNER,
    handle: 'owner.example.com',
    name: 'Owner Person',
    cutoff: '2026-11-01T00:00:00.000Z',
    defaultLang: 'tr',
  }
  fake.table(TABLES.sourceState).set('bluesky', {
    id: 'bluesky',
    __typename: 'SourceState',
    enabled: true,
    config: config === 'map' ? settings : JSON.stringify(settings),
    configuredAt: CONFIGURED,
    createdAt: CONFIGURED,
    updatedAt: CONFIGURED,
  })
}

function run(fake: FakeTables, fetch: typeof globalThis.fetch, event: object = {}, now = NOW) {
  const log = vi.fn<SyncLog>()
  const done = handleSyncEvent(event, {
    ...dynamoStores(TABLES, documents(fake)),
    fetch,
    now: () => now,
    log,
  })
  return { done, log }
}

const items = (fake: FakeTables) => [...fake.table(TABLES.externalItem).values()]
const state = (fake: FakeTables) => fake.get(TABLES.sourceState, 'bluesky')!
const lastResult = (fake: FakeTables) => readJson(state(fake).lastResult) as Record<string, unknown>
const itemWrites = (fake: FakeTables) => fake.writes.filter((w) => w.table === TABLES.externalItem)

describe('trail-sync handler against a table', () => {
  it('stores a first run as pending items shaped like AppSync’s, and records the run', async () => {
    const fake = fakeTables()
    connect(fake)
    const feed = () => [post(0, { langs: ['en'] }), post(1, { embed: embed.images({ name: 'a' }) })]
    await run(fake, bluesky(feed).fetch).done

    const rows = items(fake)
    expect(rows).toHaveLength(2)
    const [first] = rows
    expect(first).toEqual({
      id: `bluesky:${rkey(0)}`,
      __typename: 'ExternalItem',
      source: 'bluesky',
      externalId: rkey(0),
      status: 'PENDING',
      occurredAt: '2026-12-08T10:00:00.000Z',
      url: `https://bsky.app/profile/${OWNER}/post/${rkey(0)}`,
      lang: 'en',
      size: '1x1',
      locales: ['en'],
      payload: expect.any(String),
      syncedAt: NOW.toISOString(),
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    })
    // What the admin's mapper makes of it: a pending item with nothing copied.
    expect(toTrailItem(first)).toMatchObject({
      status: 'PENDING',
      locales: ['en'],
      approvedAt: null,
    })
    expect(toTrailItem(first)!.copies).toBeUndefined()

    expect(state(fake)).toMatchObject({
      lastRunAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
      backfilledTo: '2026-11-01T00:00:00.000Z',
      configuredAt: CONFIGURED,
      enabled: true,
    })
    expect(state(fake)).not.toHaveProperty('cursor')
    expect(state(fake)).not.toHaveProperty('lastError')
    expect(lastResult(fake)).toMatchObject({ trigger: 'schedule', new: 2, caughtUp: true })
  })

  it('writes nothing to the items on a second run over the same posts', async () => {
    for (const config of ['map', 'text'] as const) {
      const fake = fakeTables()
      connect(fake, config)
      const feed = () => [post(0), post(1, { embed: embed.video('v') })]
      await run(fake, bluesky(feed).fetch).done
      const before = structuredClone(items(fake))
      fake.writes.length = 0
      await run(fake, bluesky(feed).fetch, {}, new Date(NOW.getTime() + 3_600_000)).done
      expect(itemWrites(fake)).toEqual([])
      expect(items(fake)).toEqual(before)
      expect(lastResult(fake)).toMatchObject({ new: 0, updated: 0, unchanged: 2 })
    }
  })

  it('leaves what the owner approved, hid and resized as it was, and approved items on their trails', async () => {
    const fake = fakeTables()
    connect(fake)
    const feed =
      (likes: number, avatar = at.avatar(`avatar-${OWNER}`)) =>
      () => [
        post(0, {
          embed: embed.images({ name: 'photo' }),
          counts: { likeCount: likes },
          author: { avatar },
        }),
        post(1, { counts: { likeCount: likes }, author: { avatar } }),
      ]
    await run(fake, bluesky(feed(0)).fetch).done

    // The owner copies the images and approves the first on both trails, and hides the second.
    // AppSync stores the copies as a map and sets updatedAt.
    const copies = {
      [`${OWNER}/${cid(`avatar-${OWNER}`)}`]: {
        src: '/media/trail/bluesky/2026/me.webp',
        width: 400,
        height: 400,
      },
      [`${OWNER}/${cid('photo')}`]: {
        src: '/media/trail/bluesky/2026/photo.webp',
        width: 1000,
        height: 750,
      },
    }
    const table = fake.table(TABLES.externalItem)
    const [one, two] = [`bluesky:${rkey(0)}`, `bluesky:${rkey(1)}`]
    table.set(one, {
      ...table.get(one)!,
      status: 'APPROVED',
      approvedAt: '2026-12-09T09:00:00.000Z',
      size: '2x2',
      locales: ['tr', 'en'],
      copies,
      updatedAt: '2026-12-09T09:00:00.000Z',
    })
    table.set(two, {
      ...table.get(two)!,
      status: 'HIDDEN',
      lang: 'en',
      captions: '{"en":{"title":"x","place":null,"alts":[]}}',
      updatedAt: '2026-12-09T09:05:00.000Z',
    })
    const owned = (row: Row) => {
      const { payload: _p, syncedAt: _s, updatedAt: _u, ...rest } = row
      return rest
    }
    const before = items(fake).map(owned)
    const visible = (locale: 'tr' | 'en') => 'item' in toPublicTrailItem(table.get(one)!, locale)
    expect(visible('tr') && visible('en')).toBe(true)

    // New counts, and a new avatar that has no copy yet.
    fake.writes.length = 0
    await run(fake, bluesky(feed(4, at.avatar('new-avatar'))).fetch).done
    expect(
      itemWrites(fake)
        .map((w) => w.id)
        .sort()
    ).toEqual([one, two])
    expect(items(fake).map(owned)).toEqual(before)
    expect(visible('tr') && visible('en')).toBe(true)
    const payload = readJson(table.get(one)!.payload) as {
      stats: { likes: number }
      author: { avatar: string }
    }
    expect(payload.stats.likes).toBe(4)
    expect(payload.author.avatar).toBe(at.avatar(`avatar-${OWNER}`))
    expect(table.get(two)!.status).toBe('HIDDEN')
    expect(lastResult(fake)).toMatchObject({ updated: 2, keptImages: 1 })
  })

  it('decides again when the owner changes an item between the read and the write', async () => {
    const fake = fakeTables()
    connect(fake)
    await run(fake, bluesky(() => [post(0)]).fetch).done
    const id = `bluesky:${rkey(0)}`
    const send = documents(fake)
    let interfered = false
    const racing: Send = async (command) => {
      if (
        command instanceof UpdateCommand &&
        command.input.TableName === TABLES.externalItem &&
        !interfered
      ) {
        interfered = true
        const row = fake.table(TABLES.externalItem).get(id)!
        fake.table(TABLES.externalItem).set(id, {
          ...row,
          status: 'HIDDEN',
          updatedAt: '2026-12-10T11:59:00.000Z',
        })
      }
      return send(command)
    }
    const log = vi.fn<SyncLog>()
    await handleSyncEvent(
      {},
      {
        ...dynamoStores(TABLES, racing),
        fetch: bluesky(() => [post(0, { counts: { likeCount: 2 } })]).fetch,
        now: () => NOW,
        log,
      }
    )
    const row = fake.get(TABLES.externalItem, id)!
    expect(interfered).toBe(true)
    expect(row.status).toBe('HIDDEN')
    expect((readJson(row.payload) as { stats: { likes: number } }).stats.likes).toBe(2)
    expect(lastResult(fake)).toMatchObject({ updated: 1, failed: 0 })
  })

  it('keeps an item on its trails that the owner approved between the read and the write', async () => {
    const fake = fakeTables()
    connect(fake)
    await run(fake, bluesky(() => [post(0)]).fetch).done
    const id = `bluesky:${rkey(0)}`
    const send = documents(fake)
    // While the run decides on a new avatar, the owner copies the old one and approves the item.
    const racing: Send = async (command) => {
      if (command instanceof UpdateCommand && command.input.TableName === TABLES.externalItem) {
        const row = fake.table(TABLES.externalItem).get(id)!
        if (row.status === 'PENDING')
          fake.table(TABLES.externalItem).set(id, {
            ...row,
            status: 'APPROVED',
            approvedAt: '2026-12-10T11:59:00.000Z',
            copies: {
              [`${OWNER}/${cid(`avatar-${OWNER}`)}`]: { src: '/media/a.webp', width: 9, height: 9 },
            },
            updatedAt: '2026-12-10T11:59:00.000Z',
          })
      }
      return send(command)
    }
    await handleSyncEvent(
      {},
      {
        ...dynamoStores(TABLES, racing),
        fetch: bluesky(() => [post(0, { author: { avatar: at.avatar('new-avatar') } })]).fetch,
        now: () => NOW,
        log: vi.fn(),
      }
    )
    const row = fake.get(TABLES.externalItem, id)!
    expect(row.status).toBe('APPROVED')
    expect('item' in toPublicTrailItem(row, 'tr')).toBe(true)
  })

  it('brings back an item the owner deleted while it ran as a whole pending item', async () => {
    const fake = fakeTables()
    connect(fake)
    await run(fake, bluesky(() => [post(0)]).fetch).done
    const id = `bluesky:${rkey(0)}`
    // A row without updatedAt, so that only the row's existence guards the write.
    delete fake.table(TABLES.externalItem).get(id)!.updatedAt
    const send = documents(fake)
    const racing: Send = async (command) => {
      if (command instanceof UpdateCommand && command.input.TableName === TABLES.externalItem)
        fake.table(TABLES.externalItem).delete(id)
      return send(command)
    }
    await handleSyncEvent(
      {},
      {
        ...dynamoStores(TABLES, racing),
        fetch: bluesky(() => [post(0, { counts: { likeCount: 1 } })]).fetch,
        now: () => NOW,
        log: vi.fn(),
      }
    )
    expect(toTrailItem(fake.get(TABLES.externalItem, id)!)).toMatchObject({
      status: 'PENDING',
      locales: ['tr'],
    })
  })

  it('reports a run without moving a place another run or the owner moved meanwhile', async () => {
    const fake = fakeTables()
    connect(fake)
    const { states } = dynamoStores(TABLES, documents(fake))
    const report = {
      lastRunAt: NOW.toISOString(),
      lastResult: { new: 1 } as never,
      lastError: null,
      cursor: '2026-11-20T00:00:00Z',
      backfilledTo: null,
    }
    await states.record('bluesky', report, {
      cursor: '2026-11-25T00:00:00Z',
      configuredAt: CONFIGURED,
    })
    expect(state(fake)).toMatchObject({ lastRunAt: NOW.toISOString() })
    expect(state(fake)).not.toHaveProperty('cursor')
    await states.record('bluesky', report, {
      cursor: null,
      configuredAt: '2026-12-01T00:00:00.000Z',
    })
    expect(state(fake)).not.toHaveProperty('cursor')
    await states.record('bluesky', report, { cursor: null, configuredAt: CONFIGURED })
    expect(state(fake)).toMatchObject({ cursor: '2026-11-20T00:00:00Z' })
    // The admin's API may store an empty field as null rather than leave it out.
    fake.table(TABLES.sourceState).get('bluesky')!.cursor = null
    await states.record(
      'bluesky',
      { ...report, cursor: 'x' },
      { cursor: null, configuredAt: CONFIGURED }
    )
    expect(state(fake)).toMatchObject({ cursor: 'x' })
  })

  it('runs twice at once without writing an item twice', async () => {
    const fake = fakeTables()
    connect(fake)
    const feed = () => Array.from({ length: 30 }, (_, n) => post(n))
    await Promise.all([
      run(fake, bluesky(feed).fetch).done,
      run(fake, bluesky(feed).fetch, { fieldName: 'syncSource', arguments: { source: 'bluesky' } })
        .done,
    ])
    const puts = itemWrites(fake).filter((w) => w.op === 'put')
    expect(puts).toHaveLength(30)
    expect(new Set(puts.map((w) => w.id)).size).toBe(30)
    expect(items(fake)).toHaveLength(30)
  })

  it('refuses what DynamoDB refuses: an unused placeholder, an empty value list', () => {
    const fake = fakeTables()
    const base = { TableName: 't', Key: { id: 'a' }, UpdateExpression: 'SET #a = :a' }
    expect(() =>
      fake.update({
        ...base,
        ExpressionAttributeNames: { '#a': 'a', '#b': 'b' },
        ExpressionAttributeValues: { ':a': 1 },
      })
    ).toThrow(expect.objectContaining({ name: 'ValidationException' }))
    expect(() =>
      fake.update({
        ...base,
        ConditionExpression: 'attribute_exists(#a)',
        ExpressionAttributeNames: { '#a': 'a' },
        ExpressionAttributeValues: { ':a': 1 },
      })
    ).toThrow(expect.objectContaining({ name: 'ConditionalCheckFailedException' }))
  })

  it('records a failing API as the last error and writes no item', async () => {
    const fake = fakeTables()
    connect(fake)
    await run(fake, bluesky(() => [post(0)]).fetch).done
    fake.writes.length = 0
    const api = bluesky(
      () => [],
      () => new Response('{"error":"InternalServerError"}', { status: 503 })
    )
    const { done, log } = run(fake, api.fetch)
    await done
    expect(itemWrites(fake)).toEqual([])
    expect(state(fake).lastError).toBe('Bluesky had a problem answering. The next run tries again.')
    expect(lastResult(fake)).toMatchObject({ new: 0, pages: 0 })
    expect(log).toHaveBeenCalledWith({
      outcome: 'sync_error',
      from: 'bluesky',
      kind: 'server',
      status: 503,
    })

    // The next good run clears it.
    await run(fake, bluesky(() => [post(0)]).fetch).done
    expect(state(fake)).not.toHaveProperty('lastError')
  })

  it('answers "Sync now" with the run, and refuses a source it does not know', async () => {
    const fake = fakeTables()
    connect(fake)
    const { done } = run(fake, bluesky(() => [post(0)]).fetch, {
      fieldName: 'syncSource',
      arguments: { source: 'bluesky' },
    })
    const answer = (await done) as SyncRun
    expect(answer).toMatchObject({ source: 'bluesky', ran: true, error: null })
    expect(JSON.parse(answer.result!)).toMatchObject({ trigger: 'manual', new: 1 })

    const api = bluesky(() => [post(0)])
    const unknown = (await run(fake, api.fetch, {
      fieldName: 'syncSource',
      arguments: { source: 'guest-access-check-does-not-exist' },
    }).done) as SyncRun
    expect(unknown).toEqual({
      source: 'guest-access-check-does-not-exist',
      ran: false,
      result: null,
      error: 'Unknown source.',
    })
    expect(api.calls).not.toHaveBeenCalled()
    await expect(run(fake, api.fetch, { fieldName: 'listPosts' }).done).rejects.toThrow(
      'Unknown field'
    )
  })

  it('logs a source that crashes on the schedule and returns', async () => {
    const fake = fakeTables()
    // A row the table cannot give: the read throws.
    const { done, log } = (() => {
      const send: Send = async () => {
        throw Object.assign(new Error('x'), { name: 'ResourceNotFoundException' })
      }
      const log = vi.fn<SyncLog>()
      return {
        log,
        done: handleSyncEvent(
          {},
          { ...dynamoStores(TABLES, send), fetch: vi.fn(), now: () => NOW, log }
        ),
      }
    })()
    await expect(done).resolves.toBeUndefined()
    expect(log).toHaveBeenCalledWith({
      outcome: 'sync_error',
      from: 'bluesky',
      kind: 'crash',
      error: 'ResourceNotFoundException',
    })
    expect(fake.writes).toEqual([])
  })

  it('skips a source that is off or not connected on the schedule', async () => {
    const fake = fakeTables()
    const api = bluesky(() => [post(0)])
    const { done, log } = run(fake, api.fetch)
    await done
    expect(log).toHaveBeenCalledWith({
      outcome: 'source_not_connected',
      from: 'bluesky',
      trigger: 'schedule',
    })
    connect(fake)
    fake.table(TABLES.sourceState).get('bluesky')!.enabled = false
    await run(fake, api.fetch).done
    expect(api.calls).not.toHaveBeenCalled()
    expect(fake.writes).toEqual([])
  })
})
