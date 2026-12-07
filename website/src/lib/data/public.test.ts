import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSettings } from '../site'
import { localizedEntry } from '../trail/item'
import { buildFixtureTrail } from './fixtures/trail'
import { getExternalEntries } from './public'

/** Amplify mode, with the guest client's `listTrailItems` under the test's control. */
const listTrailItems = vi.hoisted(() => vi.fn())
vi.mock('./source', () => ({ getDataSource: () => 'amplify' }))
vi.mock('next/cache', () => ({ unstable_cache: <T>(fn: T) => fn }))
vi.mock('../amplify/server', () => ({ publicClient: { queries: { listTrailItems } } }))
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

describe('external entries from the backend', () => {
  beforeEach(() => {
    listTrailItems.mockReset()
  })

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
    listTrailItems.mockResolvedValueOnce({
      data: null,
      errors: [{ message: 'Validation error of type FieldUndefined' }],
    })
    expect(await getExternalEntries('tr')).toEqual([])
    listTrailItems.mockRejectedValueOnce(new Error('Network error'))
    expect(await getExternalEntries('en')).toEqual([])
    expect(error).toHaveBeenCalledTimes(1)
    expect(error.mock.calls[0]![0]).toMatch(/^Trail items unavailable, showing posts only/)
    error.mockRestore()
  })
})
