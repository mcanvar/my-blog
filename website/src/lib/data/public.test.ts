import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSettings } from '../site'
import { localizedEntry } from '../trail/item'
import { buildFixtureTrail } from './fixtures/trail'
import {
  forgetExternalEntries,
  getExternalEntries,
  getPostSummaries,
  getSiteSettings,
} from './public'
import { TRAIL_FRESHNESS } from './trail-freshness'

/** Amplify mode, with the guest client's queries under the test's control. */
const reader = vi.hoisted(() => ({
  listTrailItems: vi.fn(),
  listPublishedPosts: vi.fn(),
  getSettings: vi.fn(),
}))
const { listTrailItems, listPublishedPosts, getSettings } = reader
vi.mock('./source', () => ({ getDataSource: () => 'amplify' }))
vi.mock('next/cache', () => ({ unstable_cache: <T>(fn: T) => fn }))
vi.mock('../amplify/server', () => ({
  publicClient: {
    queries: {
      listTrailItems: reader.listTrailItems,
      listPublishedPosts: reader.listPublishedPosts,
    },
    models: { SiteSettings: { get: reader.getSettings } },
  },
}))
vi.mock('../amplify/guest', () => ({
  guestContext: () => ({}),
  withThrottleRetry: <T>(operation: () => Promise<T>) => operation(),
}))

const items = buildFixtureTrail(defaultSettings)
const post = items.find((i) => i.entry.source === 'bluesky' && i.status === 'APPROVED')!
const photo = items.find((i) => i.entry.source === 'google-photos' && i.status === 'APPROVED')!

/** What the public-reader Lambda returns for an item on one trail. */
function shaped(entry: ReturnType<typeof localizedEntry>) {
  const { id, source, occurredAt, href, lang, size, payload } = entry
  return {
    id,
    source,
    occurredAt,
    href,
    lang: lang ?? null,
    size,
    payload: JSON.stringify(payload),
  }
}

const page = (...entries: ReturnType<typeof localizedEntry>[]) => ({
  data: { items: entries.map(shaped), nextToken: null },
})

beforeEach(() => {
  listTrailItems.mockReset()
  listPublishedPosts.mockReset()
  getSettings.mockReset()
  forgetExternalEntries(['tr', 'en'])
})

describe('external entries from the backend', () => {
  it('pages through listTrailItems and keeps only entries the schema accepts', async () => {
    const photoEn = localizedEntry(photo, 'en')
    listTrailItems
      .mockResolvedValueOnce({
        data: { items: [shaped(post.entry)], nextToken: 'next' },
      })
      .mockResolvedValueOnce({
        data: {
          items: [
            shaped(photoEn),
            { ...shaped(post.entry), id: 'bluesky:http', href: 'http://bsky.app/x' },
            { ...shaped(post.entry), id: 'bluesky:broken', payload: '{' },
            null,
          ],
          nextToken: null,
        },
      })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await getExternalEntries('en')).toEqual([post.entry, photoEn])
    expect(listTrailItems.mock.calls.map(([, args]) => args)).toEqual([
      { locale: 'en', limit: 100, nextToken: undefined },
      { locale: 'en', limit: 100, nextToken: 'next' },
    ])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('bluesky:http'))
    warn.mockRestore()
  })

  it('shows no external entries, and logs once, when the backend lacks the query', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    listTrailItems.mockImplementationOnce(() => {
      throw new TypeError("Cannot read properties of undefined (reading 'listTrailItems')")
    })
    expect(await getExternalEntries('tr')).toEqual([])
    forgetExternalEntries(['tr'])
    listTrailItems.mockResolvedValueOnce({
      data: null,
      errors: [{ message: 'Validation error of type FieldUndefined' }],
    })
    expect(await getExternalEntries('tr')).toEqual([])
    listTrailItems.mockRejectedValueOnce(new Error('Network error'))
    expect(await getExternalEntries('en')).toEqual([])
    expect(listTrailItems).toHaveBeenCalledTimes(3)
    expect(error).toHaveBeenCalledTimes(1)
    expect(error.mock.calls[0]![0]).toMatch(/^Trail items unavailable, showing posts only/)
    error.mockRestore()
  })
})

describe('how long a trail keeps its external entries', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-10T12:00:00Z') })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it(`serves an item hidden in the table to nobody after ${TRAIL_FRESHNESS.data} s, with no request in between`, async () => {
    const photoEn = localizedEntry(photo, 'en')
    listTrailItems.mockResolvedValueOnce(page(post.entry, photoEn))
    expect(await getExternalEntries('en')).toEqual([post.entry, photoEn])

    // Hidden by an inbox action on another server instance: nothing here is told.
    listTrailItems.mockResolvedValue(page(photoEn))
    vi.advanceTimersByTime(TRAIL_FRESHNESS.data * 1000 - 1)
    expect(await getExternalEntries('en')).toEqual([post.entry, photoEn])
    vi.advanceTimersByTime(1)
    expect(await getExternalEntries('en')).toEqual([photoEn])
    expect(listTrailItems).toHaveBeenCalledTimes(2)

    // Approved again: back within the same time.
    listTrailItems.mockResolvedValue(page(post.entry, photoEn))
    vi.advanceTimersByTime(TRAIL_FRESHNESS.data * 1000)
    expect(await getExternalEntries('en')).toEqual([post.entry, photoEn])
  })

  it('reads each trail once at a time and once per lifetime, whatever the traffic', async () => {
    listTrailItems.mockImplementation(async (_context, { locale }: { locale: 'tr' | 'en' }) =>
      page(localizedEntry(photo, locale))
    )
    const requests = Array.from({ length: 50 }, (_, i) => getExternalEntries(i % 2 ? 'tr' : 'en'))
    await Promise.all(requests)
    for (let second = 1; second < TRAIL_FRESHNESS.data; second++) {
      vi.advanceTimersByTime(1000)
      await Promise.all([getExternalEntries('tr'), getExternalEntries('en')])
    }
    expect(listTrailItems.mock.calls.map(([, { locale }]) => locale).sort()).toEqual(['en', 'tr'])
  })

  it('reads anew at once on the instance whose inbox made a change', async () => {
    listTrailItems.mockResolvedValueOnce(page(post.entry)).mockResolvedValueOnce(page())
    expect(await getExternalEntries('en')).toEqual([post.entry])
    forgetExternalEntries(['en'])
    expect(await getExternalEntries('en')).toEqual([])
  })

  it('keeps showing posts only for one lifetime when the backend fails, without asking again', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    listTrailItems.mockRejectedValue(new Error('Network error'))
    for (let n = 0; n < 5; n++) expect(await getExternalEntries('tr')).toEqual([])
    expect(listTrailItems).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(TRAIL_FRESHNESS.data * 1000)
    expect(await getExternalEntries('tr')).toEqual([])
    expect(listTrailItems).toHaveBeenCalledTimes(2)
    error.mockRestore()
  })
})

describe('posts and settings on pages built on each request', () => {
  it('make the requests that find them stale share one read', async () => {
    let finish!: () => void
    listPublishedPosts.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ data: { items: [], nextToken: null } })
        })
    )
    getSettings.mockResolvedValue({ data: null })
    const requests = Array.from({ length: 20 }, () =>
      Promise.all([getPostSummaries('tr'), getSiteSettings()])
    )
    await vi.waitFor(() => expect(listPublishedPosts).toHaveBeenCalled())
    finish()
    expect(await Promise.all(requests)).toEqual(Array(20).fill([[], defaultSettings]))
    expect(listPublishedPosts).toHaveBeenCalledTimes(1)
    expect(getSettings).toHaveBeenCalledTimes(1)

    // The data cache decides when they are read again; each read is its own.
    listPublishedPosts.mockResolvedValue({ data: { items: [], nextToken: null } })
    await getPostSummaries('tr')
    expect(listPublishedPosts).toHaveBeenCalledTimes(2)
  })
})
