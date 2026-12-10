import { BatchGetCommand, GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { describe, expect, it, vi } from 'vitest'
import { readJson, toTrailItem } from '../../../src/lib/data/mappers'
import { feedItem } from '../../../src/test/bluesky'
import { fakeTables, type FakeTables, type Row } from '../../../src/test/fake-table'
import {
  CHANNEL,
  channelAnswer,
  errorAnswer,
  playlistAnswer,
  SHORTS,
  videoResource,
  videosAnswer,
} from '../../../src/test/youtube'
import { NO_KEY } from '../../../src/lib/trail/sources/youtube/channel'
import type { SyncLog } from '../../../src/lib/trail/sync'
import { toPublicTrailItem } from '../public-reader/queries'
import { handleSyncEvent, type ChannelAnswer, type SyncRun } from './events'
import { youtubeKey } from './secrets'
import { dynamoStores, type Send } from './store'

/*
 * The handler as the Lambda runs it, with both sources connected, against a table in memory.
 * Bluesky and YouTube are stubs behind one `fetch`, as they are behind the Lambda's.
 */

const TABLES = { externalItem: 'ExternalItem-test', sourceState: 'SourceState-test' }
const NOW = new Date('2026-12-10T12:00:00.000Z')
const CONFIGURED = '2026-12-09T08:00:00.000Z'
const KEY = 'testkey'

function documents(fake: FakeTables): Send {
  const clean = (row: Row) =>
    Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined))
  return async (command) => {
    if (command instanceof GetCommand)
      return { Item: fake.get(command.input.TableName!, command.input.Key!.id as string) }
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

/** Both sources as the admin's API stores them. */
function connect(fake: FakeTables) {
  const row = (id: string, config: object) => ({
    id,
    __typename: 'SourceState',
    enabled: true,
    config,
    configuredAt: CONFIGURED,
    createdAt: CONFIGURED,
    updatedAt: CONFIGURED,
  })
  const table = fake.table(TABLES.sourceState)
  table.set(
    'bluesky',
    row('bluesky', {
      did: 'did:plc:testownertestownertest22',
      handle: 'owner.example.com',
      name: 'Owner Person',
      cutoff: '2026-11-01T00:00:00.000Z',
      defaultLang: 'tr',
    })
  )
  table.set(
    'youtube',
    row('youtube', {
      channelId: CHANNEL,
      handle: '@testperson',
      name: 'Test Person',
      cutoff: '2026-11-01T00:00:00.000Z',
      defaultLang: 'tr',
    })
  )
}

const SHORT = 'shortshort1'
const VIDEO = 'videovideo1'

/** Both APIs behind one fetch; either may fail. */
function apis(fail: { bluesky?: Response; youtube?: Response } = {}) {
  const asked: { host: string; key: string | null; url: string }[] = []
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    asked.push({
      host: url.host,
      key: new Headers(init?.headers).get('x-goog-api-key'),
      url: url.href,
    })
    const json = (body: unknown) => new Response(JSON.stringify(body))
    if (url.host === 'public.api.bsky.app') {
      if (fail.bluesky) return fail.bluesky.clone()
      return json({
        feed: [
          feedItem({
            did: 'did:plc:testownertestownertest22',
            rkey: '3mboth0000001',
            createdAt: '2026-12-08T10:00:00.000Z',
            text: 'Bir not.',
          }),
        ],
      })
    }
    if (fail.youtube) return fail.youtube.clone()
    if (url.pathname.endsWith('/channels')) return json(channelAnswer())
    if (url.pathname.endsWith('/playlistItems')) {
      const shorts = url.searchParams.get('playlistId') === SHORTS
      return json(
        playlistAnswer([
          [SHORT, '2026-12-07T10:00:00Z'],
          ...(shorts ? [] : ([[VIDEO, '2026-12-06T10:00:00Z']] as [string, string][])),
        ])
      )
    }
    return json(
      videosAnswer(
        videoResource({
          id: SHORT,
          publishedAt: '2026-12-07T10:00:00Z',
          duration: 'PT40S',
          player: [563, 1000],
          defaultLanguage: 'en',
        }),
        videoResource({ id: VIDEO, publishedAt: '2026-12-06T10:00:00Z' })
      )
    )
  })
  return { fetch: fetch as unknown as typeof globalThis.fetch, asked }
}

function run(
  fake: FakeTables,
  fetch: typeof globalThis.fetch,
  event: object = {},
  key: string | null = KEY,
  send: Send = documents(fake)
) {
  const log = vi.fn<SyncLog>()
  const done = handleSyncEvent(event, {
    ...dynamoStores(TABLES, send),
    fetch,
    now: () => NOW,
    log,
    secrets: { youtube: key },
  })
  return { done, log }
}

const rows = (fake: FakeTables) => [...fake.table(TABLES.externalItem).values()]
const state = (fake: FakeTables, source: string) => fake.get(TABLES.sourceState, source)!
const lastResult = (fake: FakeTables, source: string) =>
  readJson(state(fake, source).lastResult) as Record<string, unknown>

describe('trail-sync with Bluesky and YouTube', () => {
  it('syncs both sources in one scheduled run, each into its own state', async () => {
    const fake = fakeTables()
    connect(fake)
    const api = apis()
    await run(fake, api.fetch).done

    expect(
      rows(fake)
        .map((row) => row.id)
        .sort()
    ).toEqual(['bluesky:3mboth0000001', `youtube:${SHORT}`, `youtube:${VIDEO}`])
    const short = fake.get(TABLES.externalItem, `youtube:${SHORT}`)!
    expect(short).toMatchObject({
      __typename: 'ExternalItem',
      source: 'youtube',
      externalId: SHORT,
      status: 'PENDING',
      url: `https://www.youtube.com/shorts/${SHORT}`,
      lang: 'en',
      size: '2x2',
      locales: ['en'],
      payload: expect.any(String),
    })
    expect(toTrailItem(short)).toMatchObject({
      status: 'PENDING',
      entry: { payload: { kind: 'short' } },
    })
    expect(toTrailItem(fake.get(TABLES.externalItem, `youtube:${VIDEO}`))).toMatchObject({
      locales: ['tr'],
      entry: { payload: { kind: 'video' } },
    })
    expect(lastResult(fake, 'youtube')).toMatchObject({ new: 2, quota: 4, caughtUp: true })
    expect(lastResult(fake, 'bluesky')).toMatchObject({ new: 1 })
    expect(lastResult(fake, 'bluesky')).not.toHaveProperty('quota')
    // The key went to YouTube, in a header, and nowhere else.
    for (const { host, key, url } of api.asked) {
      expect(key).toBe(host === 'www.googleapis.com' ? KEY : null)
      expect(url).not.toContain(KEY)
    }
    expect(new Set(api.asked.map((a) => a.host))).toEqual(
      new Set(['public.api.bsky.app', 'www.googleapis.com'])
    )
    expect(
      JSON.stringify([
        ...fake.table(TABLES.externalItem).values(),
        ...fake.table(TABLES.sourceState).values(),
      ])
    ).not.toContain(KEY)
  })

  it('never lets one source stop the other', async () => {
    const quota = new Response(
      JSON.stringify(errorAnswer(403, 'quotaExceeded', 'Quota exceeded.')),
      { status: 403 }
    )
    const fake = fakeTables()
    connect(fake)
    const { log } = await (async () => {
      const r = run(fake, apis({ youtube: quota }).fetch)
      await r.done
      return r
    })()
    expect(rows(fake).map((row) => row.id)).toEqual(['bluesky:3mboth0000001'])
    expect(state(fake, 'youtube').lastError).toMatch(/used up its quota/)
    expect(state(fake, 'bluesky')).not.toHaveProperty('lastError')
    expect(log).toHaveBeenCalledWith({
      outcome: 'sync_error',
      from: 'youtube',
      kind: 'quota',
      status: 403,
    })

    const other = fakeTables()
    connect(other)
    await run(other, apis({ bluesky: new Response('{}', { status: 503 }) }).fetch).done
    expect(
      rows(other)
        .map((row) => row.id)
        .sort()
    ).toEqual([`youtube:${SHORT}`, `youtube:${VIDEO}`])
    expect(state(other, 'bluesky').lastError).toMatch(/Bluesky had a problem/)

    // A source that throws is logged; the other still runs.
    const crashing = fakeTables()
    connect(crashing)
    const send = documents(crashing)
    const broken: Send = async (command) => {
      if (command instanceof GetCommand && command.input.Key!.id === 'youtube')
        throw Object.assign(new Error('x'), { name: 'InternalServerError' })
      return send(command)
    }
    const crashed = run(crashing, apis().fetch, {}, KEY, broken)
    await expect(crashed.done).resolves.toBeUndefined()
    expect(crashed.log).toHaveBeenCalledWith({
      outcome: 'sync_error',
      from: 'youtube',
      kind: 'crash',
      error: 'InternalServerError',
    })
    expect(rows(crashing).map((row) => row.id)).toEqual(['bluesky:3mboth0000001'])
  })

  it('says no key is set, asks YouTube nothing, and syncs Bluesky all the same', async () => {
    const fake = fakeTables()
    connect(fake)
    const api = apis()
    const { done, log } = run(fake, api.fetch, {}, null)
    await done
    expect(api.asked.every((a) => a.host === 'public.api.bsky.app')).toBe(true)
    expect(state(fake, 'youtube')).toMatchObject({
      lastError: NO_KEY,
      lastRunAt: NOW.toISOString(),
    })
    expect(rows(fake).map((row) => row.id)).toEqual(['bluesky:3mboth0000001'])
    expect(log).toHaveBeenCalledWith({
      outcome: 'sync_error',
      from: 'youtube',
      kind: 'no-key',
      status: null,
    })
    // "Sync now" says so too.
    const now = (await run(
      fake,
      api.fetch,
      { fieldName: 'syncSource', arguments: { source: 'youtube' } },
      null
    ).done) as SyncRun
    expect(now).toEqual({ source: 'youtube', ran: false, result: null, error: NO_KEY })
  })

  it('answers "Sync now" for YouTube with the run, and keeps approved items on their trails', async () => {
    const fake = fakeTables()
    connect(fake)
    await run(fake, apis().fetch).done
    const table = fake.table(TABLES.externalItem)
    const id = `youtube:${VIDEO}`
    table.set(id, {
      ...table.get(id)!,
      status: 'APPROVED',
      approvedAt: '2026-12-09T09:00:00.000Z',
      locales: ['tr', 'en'],
      size: '2x1',
      copies: {
        'avatar/testchannelavatarpath00': {
          src: '/media/trail/youtube/avatars/a-128x128.webp',
          width: 128,
          height: 128,
        },
        [`${VIDEO}/thumbnail`]: {
          src: '/media/trail/youtube/2026/v-rs-1280x720.webp',
          width: 1280,
          height: 720,
        },
      },
      updatedAt: '2026-12-09T09:00:00.000Z',
    })
    const visible = (locale: 'tr' | 'en') => 'item' in toPublicTrailItem(table.get(id)!, locale)
    expect(visible('tr') && visible('en')).toBe(true)
    const answer = (await run(fake, apis().fetch, {
      fieldName: 'syncSource',
      arguments: { source: 'youtube' },
    }).done) as SyncRun
    expect(answer).toMatchObject({ source: 'youtube', ran: true, error: null })
    expect(JSON.parse(answer.result!)).toMatchObject({
      trigger: 'manual',
      new: 0,
      unchanged: 2,
      quota: 4,
    })
    expect(table.get(id)).toMatchObject({ status: 'APPROVED', size: '2x1', locales: ['tr', 'en'] })
    expect(visible('tr') && visible('en')).toBe(true)
  })

  it('looks up a channel with the key only the function has, and returns no key', async () => {
    const fake = fakeTables()
    const api = apis()
    const lookup = (channel: string, key: string | null = KEY) =>
      run(fake, api.fetch, { fieldName: 'lookUpYouTubeChannel', arguments: { channel } }, key)
    const found = lookup('https://www.youtube.com/@testperson')
    expect(await found.done).toEqual({
      ok: true,
      channelId: CHANNEL,
      name: 'Test Person',
      handle: '@testperson',
      reason: null,
      error: null,
    } satisfies ChannelAnswer)
    expect(found.log).toHaveBeenCalledWith({ outcome: 'channel_lookup', ok: true, reason: null })
    expect(await lookup('@testperson', null).done).toEqual({
      ok: false,
      channelId: null,
      name: null,
      handle: null,
      reason: 'no-key',
      error: NO_KEY,
    })
    api.asked.length = 0
    expect(await lookup('guest-access-check-does-not-exist').done).toMatchObject({
      ok: false,
      reason: 'input',
    })
    expect(api.asked).toEqual([])
    expect(JSON.stringify([found.log.mock.calls])).not.toContain(KEY)
    expect(fake.writes).toEqual([])
  })
})

describe('the YouTube key in the function’s environment', () => {
  it('is the secret’s value, and none while Amplify has nothing to put there', () => {
    expect(youtubeKey({ YOUTUBE_API_KEY: KEY })).toBe(KEY)
    expect(youtubeKey({ YOUTUBE_API_KEY: `  ${KEY}\n` })).toBe(KEY)
    for (const value of [
      undefined,
      '',
      '   ',
      '<value will be resolved during runtime>',
      '<placeholder>',
      'two words',
    ])
      expect(youtubeKey({ YOUTUBE_API_KEY: value }), String(value)).toBeNull()
  })
})
