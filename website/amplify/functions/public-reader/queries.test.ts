import { describe, expect, it, vi } from 'vitest'
import { buildFixtureTrail } from '../../../src/lib/data/fixtures/trail'
import { defaultSettings } from '../../../src/lib/site'
import type { PhotosPayload } from '../../../src/lib/trail/entry'
import type { TrailItem } from '../../../src/lib/trail/item'
import {
  decodeToken,
  encodeToken,
  getPublishedPost,
  isLive,
  isPublicOn,
  listApprovedComments,
  listPublishedPosts,
  listTrailItems,
  routePublicQuery,
  type QueryFn,
  type ReaderLog,
} from './queries'

const NOW = '2026-10-29T00:00:00.000Z'

describe('public reader', () => {
  it('treats only published (or due scheduled) posts as live', () => {
    expect(isLive({ status: 'PUBLISHED', publishedAt: '2026-01-01T00:00:00.000Z' }, NOW)).toBe(true)
    expect(isLive({ status: 'SCHEDULED', publishedAt: '2026-01-01T00:00:00.000Z' }, NOW)).toBe(true)
    expect(isLive({ status: 'SCHEDULED', publishedAt: '2027-01-01T00:00:00.000Z' }, NOW)).toBe(
      false
    )
    expect(isLive({ status: 'DRAFT', publishedAt: '2026-01-01T00:00:00.000Z' }, NOW)).toBe(false)
    expect(isLive({ status: 'PUBLISHED' }, NOW)).toBe(false)
  })

  it('queries the locale index up to now and filters out anything not live', async () => {
    const query = vi.fn<QueryFn>().mockResolvedValue({
      Items: [
        { id: 'a', status: 'PUBLISHED', publishedAt: '2026-10-01T00:00:00.000Z' },
        { id: 'b', status: 'DRAFT', publishedAt: '2026-10-01T00:00:00.000Z' },
      ],
      LastEvaluatedKey: { id: 'a' },
    })
    const result = await listPublishedPosts(query, 'Post', { locale: 'tr', limit: 500 }, NOW)
    const input = query.mock.calls[0]![0]
    expect(input.IndexName).toBe('byLocale')
    expect(input.ExpressionAttributeValues).toMatchObject({ ':locale': 'tr', ':now': NOW })
    expect(input.Limit).toBe(50)
    expect(result.items.map((i) => i.id)).toEqual(['a'])
    expect(decodeToken(result.nextToken)).toEqual({ id: 'a' })
  })

  it('never returns a draft by slug', async () => {
    const query = vi.fn<QueryFn>().mockResolvedValue({
      Items: [{ id: 'x', status: 'DRAFT', publishedAt: '2026-01-01T00:00:00.000Z' }],
    })
    expect(await getPublishedPost(query, 'Post', { locale: 'tr', slug: 'x' }, NOW)).toBeNull()
  })

  it('returns only approved comments', async () => {
    const query = vi.fn<QueryFn>().mockResolvedValue({
      Items: [
        { id: '1', status: 'APPROVED' },
        { id: '2', status: 'PENDING' },
      ],
    })
    const comments = await listApprovedComments(query, 'Comment', { postId: 'p' })
    expect(comments.map((c) => c.id)).toEqual(['1'])
  })

  it('round-trips pagination tokens and ignores garbage', () => {
    expect(decodeToken(encodeToken({ a: 1 }))).toEqual({ a: 1 })
    expect(decodeToken('not-base64-json')).toBeUndefined()
  })

  it('routes the Amplify Gen 2 event shape (fieldName at the top level)', async () => {
    const query = vi.fn<QueryFn>().mockResolvedValue({ Items: [] })
    const tables = { post: 'Post', comment: 'Comment', externalItem: 'ExternalItem' }
    const log = vi.fn<ReaderLog>()
    await routePublicQuery(
      { fieldName: 'listPublishedPosts', arguments: { locale: 'en' } },
      query,
      tables,
      log
    )
    expect(query.mock.calls[0]![0]).toMatchObject({ TableName: 'Post', IndexName: 'byLocale' })
    await routePublicQuery(
      { fieldName: 'listApprovedComments', arguments: { postId: 'p' } },
      query,
      tables,
      log
    )
    expect(query.mock.calls[1]![0]).toMatchObject({ TableName: 'Comment', IndexName: 'byPost' })
    await routePublicQuery(
      { fieldName: 'listTrailItems', arguments: { locale: 'tr', limit: 5 } },
      query,
      tables,
      log
    )
    expect(query.mock.calls[2]![0]).toMatchObject({
      TableName: 'ExternalItem',
      IndexName: 'byStatus',
      Limit: 5,
    })
    await expect(routePublicQuery({ arguments: {} }, query, tables, log)).rejects.toThrow(
      'Unknown field'
    )
  })
})

const fixtures = buildFixtureTrail(defaultSettings)
function fixture(test: (item: TrailItem) => boolean): TrailItem {
  const item = fixtures.find(test)
  if (!item) throw new Error('No such fixture')
  return structuredClone(item)
}
const trPost = fixture((i) => i.entry.source === 'bluesky' && i.status === 'APPROVED')
const enPost = fixture(
  (i) => i.entry.source === 'bluesky' && i.status === 'APPROVED' && i.locales.includes('en')
)
const pendingPost = fixture((i) => i.entry.source === 'bluesky' && i.status === 'PENDING')
const review = fixture((i) => i.entry.source === 'google-maps' && i.status === 'APPROVED')
const photo = fixture((i) => i.entry.source === 'google-photos' && i.status === 'APPROVED')

/** An item as the table holds it. AppSync stores JSON fields as maps; a writer may store text. */
function row(
  item: TrailItem,
  change: Record<string, unknown> = {},
  json: 'map' | 'text' = 'map'
): Record<string, unknown> {
  const { entry } = item
  const encode = (value: unknown) =>
    json === 'text' && value !== undefined ? JSON.stringify(value) : value
  return {
    __typename: 'ExternalItem',
    id: item.id,
    source: entry.source,
    externalId: item.id.slice(entry.source.length + 1),
    status: item.status,
    occurredAt: entry.occurredAt,
    url: entry.href ?? undefined,
    lang: entry.lang,
    size: entry.size,
    locales: item.locales,
    payload: encode(entry.payload),
    captions: encode(item.captions),
    approvedAt: item.approvedAt,
    syncedAt: item.syncedAt,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    ...change,
  }
}

async function read(rows: Record<string, unknown>[], locale = 'tr', nextToken?: string) {
  const query = vi.fn<QueryFn>().mockResolvedValue({ Items: rows })
  const log = vi.fn<ReaderLog>()
  const result = await listTrailItems(query, 'ExternalItem', { locale, nextToken }, log)
  return { result, query, log, ids: result.items.map((item) => item.id) }
}

describe('public reader: trail items', () => {
  it('asks the status index for APPROVED items of one trail, newest first', async () => {
    const { query, ids } = await read([row(trPost), row(review), row(photo)])
    expect(ids).toEqual([trPost.id, review.id, photo.id])
    const input = query.mock.calls[0]![0]
    expect(input).toMatchObject({
      TableName: 'ExternalItem',
      IndexName: 'byStatus',
      KeyConditionExpression: '#status = :approved',
      FilterExpression: 'contains(#locales, :locale)',
      ExpressionAttributeNames: { '#status': 'status', '#locales': 'locales' },
      ExpressionAttributeValues: { ':approved': 'APPROVED', ':locale': 'tr' },
      ScanIndexForward: false,
      Limit: 50,
    })
  })

  it('withholds anything the index returns that is not approved for this trail', async () => {
    const { ids, log } = await read([
      row(pendingPost),
      row(trPost, { id: 'bluesky:hidden', status: 'HIDDEN' }),
      row(trPost, { id: 'bluesky:gone', status: 'GONE' }),
      row(trPost, { id: 'bluesky:lowercase', status: 'approved' }),
      row(trPost, { id: 'bluesky:no-status', status: undefined }),
      row(enPost),
      row(trPost, { id: 'bluesky:no-locales', locales: undefined }),
      row(trPost, { id: 'bluesky:locales-text', locales: 'tr' }),
      row(trPost),
    ])
    expect(ids).toEqual([trPost.id])
    expect(log.mock.calls.map(([entry]) => entry)).toEqual(
      [
        pendingPost.id,
        'bluesky:hidden',
        'bluesky:gone',
        'bluesky:lowercase',
        'bluesky:no-status',
        enPost.id,
        'bluesky:no-locales',
        'bluesky:locales-text',
      ].map((id) => ({ outcome: 'trail_item_withheld', id }))
    )
    expect(isPublicOn({ status: 'APPROVED', locales: ['tr', 'en'] }, 'en')).toBe(true)
    expect(isPublicOn({ status: 'APPROVED', locales: ['tr'] }, 'en')).toBe(false)
  })

  it('gives a photo only the words of the trail it is shown on', async () => {
    for (const [locale, other] of [
      ['tr', 'en'],
      ['en', 'tr'],
    ] as const) {
      const { result } = await read([row(photo)], locale)
      const [item] = result.items
      const payload = JSON.parse(item!.payload) as PhotosPayload
      const words = photo.captions![locale]!
      expect(item!.lang).toBe(locale)
      expect(payload.title).toBe(words.title)
      expect(payload.place).toBe(words.place)
      expect(payload.photos.map((p) => p.alt)).toEqual(words.alts)
      const foreign = photo.captions![other]!
      for (const text of [foreign.title, foreign.place, ...foreign.alts]) {
        if (text && !Object.values(words).flat().includes(text))
          expect(JSON.stringify(item)).not.toContain(text)
      }
    }
    // Without its words for this trail, a photo is not shown there at all.
    const { ids, log } = await read([row(photo, { captions: { tr: photo.captions!.tr } })], 'en')
    expect(ids).toEqual([])
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'trail_item_dropped', id: photo.id, reason: 'not_public' })
    )
  })

  it('reads JSON fields stored as maps, as JSON text, or as JSON text encoded twice', async () => {
    const twice = (value: unknown) => JSON.stringify(JSON.stringify(value))
    const asMap = await read([row(photo), row(trPost)])
    const asText = await read([row(photo, {}, 'text'), row(trPost, {}, 'text')])
    const asTextTwice = await read([
      row(photo, { payload: twice(photo.entry.payload), captions: twice(photo.captions) }),
      row(trPost, { payload: twice(trPost.entry.payload) }),
    ])
    expect(asMap.result.items).toHaveLength(2)
    expect(asText.result.items).toEqual(asMap.result.items)
    expect(asTextTwice.result.items).toEqual(asMap.result.items)
    expect(JSON.parse(asMap.result.items[1]!.payload)).toEqual(trPost.entry.payload)
  })

  it('drops an item it cannot shape, keeps the page, and logs only the id', async () => {
    const { ids, log } = await read([
      row(trPost, { id: 'bluesky:broken-json', payload: '{"text": "Gizli' }),
      row(trPost, { id: 'bluesky:no-payload', payload: undefined }),
      row(trPost, { id: 'bluesky:http', url: 'http://bsky.app/profile/x/post/1' }),
      row(trPost, { id: 'bluesky:no-time', occurredAt: undefined }),
      row(trPost, { id: 'mastodon:x', source: 'mastodon' }),
      row(trPost, { id: 'bluesky:bad-size', size: '3x3' }),
      row(trPost, { id: 'bluesky:bad-text', payload: { ...trPost.entry.payload, text: 42 } }),
      row(review),
    ])
    expect(ids).toEqual([review.id])
    const logged = log.mock.calls.map(([entry]) => entry)
    expect(logged.map((entry) => [entry.id, entry.reason])).toEqual([
      ['bluesky:broken-json', 'unreadable'],
      ['bluesky:no-payload', 'unreadable'],
      ['bluesky:http', 'invalid'],
      ['bluesky:no-time', 'unreadable'],
      ['mastodon:x', 'unreadable'],
      ['bluesky:bad-size', 'unreadable'],
      ['bluesky:bad-text', 'invalid'],
    ])
    expect(logged[2]).toMatchObject({ outcome: 'trail_item_dropped', field: 'href' })
    const text = JSON.stringify(logged)
    if (trPost.entry.source !== 'bluesky') throw new Error('Not a Bluesky post')
    expect(text).not.toContain('Gizli')
    expect(text).not.toContain(trPost.entry.payload.text.slice(0, 20))
  })

  it('drops a photo whose photos or captions cannot be read, and keeps the page', async () => {
    const rows = [
      row(photo, { id: 'google-photos:no-photos', payload: { title: 'Gizli', place: null } }),
      row(photo, { id: 'google-photos:photos-text', payload: { photos: 'a.webp', total: 1 } }),
      row(photo, { id: 'google-photos:photos-map', payload: '{"photos": {"0": {}}}' }),
      row(photo, { id: 'google-photos:payload-null', payload: 'null' }),
      row(review, { id: 'google-maps:no-photos', payload: { rating: 5 } }),
      row(photo, { id: 'google-photos:captions-text', captions: 'Gizli' }),
      row(photo, { id: 'google-photos:captions-list', captions: ['tr', 'en'] }),
      row(photo, { id: 'google-photos:captions-words', captions: { en: 'Gizli', tr: null } }),
      row(review),
    ]
    for (const locale of ['tr', 'en']) {
      const { result, log } = await read(rows, locale)
      expect(result.items.map((item) => item.id)).toEqual(locale === 'tr' ? [review.id] : [])
      const dropped = log.mock.calls
        .map(([entry]) => entry)
        .filter((entry) => entry.outcome === 'trail_item_dropped')
      expect(dropped.map((entry) => [entry.id, entry.reason])).toEqual(
        [
          ['google-photos:no-photos', 'unreadable'],
          ['google-photos:photos-text', 'unreadable'],
          ['google-photos:photos-map', 'unreadable'],
          ['google-photos:payload-null', 'unreadable'],
          ['google-maps:no-photos', 'unreadable'],
          ['google-photos:captions-text', 'not_public'],
          ['google-photos:captions-list', 'not_public'],
          ['google-photos:captions-words', 'not_public'],
        ].filter(([id]) => locale === 'tr' || !id!.startsWith('google-maps'))
      )
      expect(JSON.stringify(log.mock.calls)).not.toContain('Gizli')
    }
  })

  it('hands out paging tokens that come back as the start key', async () => {
    const key = { id: trPost.id, status: 'APPROVED', occurredAt: trPost.entry.occurredAt }
    const query = vi
      .fn<QueryFn>()
      .mockResolvedValue({ Items: [row(trPost)], LastEvaluatedKey: key })
    const log = vi.fn<ReaderLog>()
    const first = await listTrailItems(query, 'ExternalItem', { locale: 'tr', limit: 1 }, log)
    expect(query.mock.calls[0]![0].ExclusiveStartKey).toBeUndefined()
    expect(query.mock.calls[0]![0].Limit).toBe(1)
    expect(first.nextToken).toEqual(expect.any(String))
    query.mockResolvedValueOnce({ Items: [] })
    const second = await listTrailItems(
      query,
      'ExternalItem',
      { locale: 'tr', limit: 1, nextToken: first.nextToken },
      log
    )
    expect(query.mock.calls[1]![0].ExclusiveStartKey).toEqual(key)
    expect(second.nextToken).toBeNull()
    await listTrailItems(query, 'ExternalItem', { locale: 'tr', nextToken: 'garbage' }, log)
    expect(query.mock.calls[2]![0].ExclusiveStartKey).toBeUndefined()
  })

  it('returns exactly the public fields, and only the payload the schema knows', async () => {
    const leaky = row(review, {
      payload: { ...review.entry.payload, coordinates: { lat: 40.9, lng: 40.1 }, internal: 'x' },
      occurredAt: '2026-09-28T21:10:00+03:00',
    })
    const { result } = await read([leaky, row(photo)])
    expect(result.items).toHaveLength(2)
    for (const item of result.items) {
      expect(Object.keys(item).sort()).toEqual([
        'href',
        'id',
        'lang',
        'occurredAt',
        'payload',
        'size',
        'source',
      ])
      expect(typeof item.payload).toBe('string')
    }
    const [shaped, shapedPhoto] = result.items
    expect(shaped).toMatchObject({
      id: review.id,
      source: 'google-maps',
      occurredAt: '2026-09-28T18:10:00.000Z',
      href: review.entry.href,
      lang: review.entry.lang,
      size: review.entry.size,
    })
    expect(JSON.parse(shaped!.payload)).toEqual(review.entry.payload)
    expect(shaped!.payload).not.toMatch(/coordinates|internal|40\.9/)
    expect(shapedPhoto!.href).toBeNull()
  })

  it('gives guests an item’s copies in its payload, never the record of copies', async () => {
    const copied = fixture((i) => i.id === 'bluesky:3m7tcopied002')
    const copies = copied.copies!
    const keys = Object.keys(copies)
    expect(keys.length).toBeGreaterThan(0)
    for (const json of ['map', 'text'] as const) {
      const { result } = await read([
        row(copied, {
          status: 'APPROVED',
          copies: json === 'map' ? copies : JSON.stringify(copies),
        }),
      ])
      const [item] = result.items
      expect(item?.id).toBe(copied.id)
      const text = JSON.stringify(item)
      expect(text).not.toMatch(/copies/)
      for (const key of keys) expect(text).not.toContain(key.split('/')[1])
      expect(text).not.toMatch(/bsky\.app\/img|video\.bsky\.app/)
      for (const copy of Object.values(copies)) expect(text).toContain(copy.src.slice(0, 40))
    }
  })

  it('answers a trail it does not know with nothing, without reading the table', async () => {
    const query = vi.fn<QueryFn>()
    const result = await listTrailItems(query, 'ExternalItem', { locale: 'de' }, vi.fn())
    expect(result).toEqual({ items: [], nextToken: null })
    expect(query).not.toHaveBeenCalled()
  })
})
