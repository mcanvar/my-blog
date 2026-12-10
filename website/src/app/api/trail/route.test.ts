import { NextRequest } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fixtureStore } from '@/lib/data/fixtures/store'
import { forgetExternalEntries } from '@/lib/data/public'
import { TRAIL_API_CACHE_CONTROL, TRAIL_FRESHNESS } from '@/lib/data/trail-freshness'
import { cacheLifetimes } from '@/test/cache-control'
import { GET } from './route'

const store = globalThis as { __blogFixtureStore?: unknown }

async function trailIds(locale: 'tr' | 'en') {
  const ids: string[] = []
  for (let n = 1; ; n++) {
    const response = await GET(
      new NextRequest(`http://localhost/api/trail?locale=${locale}&page=${n}`)
    )
    const data = (await response.json()) as { items: { id: string }[]; totalPages: number }
    ids.push(...data.items.map((item) => item.id))
    if (n >= data.totalPages) return ids
  }
}

describe('/api/trail', () => {
  beforeEach(() => {
    vi.stubEnv('BLOG_DATA_SOURCE', 'fixtures')
    delete store.__blogFixtureStore
    forgetExternalEntries(['tr', 'en'])
    vi.useFakeTimers({ now: new Date('2026-12-10T12:00:00Z') })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  it('lets a CDN keep an answer for a few seconds and nobody keep it stale', async () => {
    const response = await GET(new NextRequest('http://localhost/api/trail?locale=tr&page=1'))
    expect(response.headers.get('Cache-Control')).toBe(TRAIL_API_CACHE_CONTROL)
    expect(cacheLifetimes(response.headers.get('Cache-Control'))).toEqual({
      shared: TRAIL_FRESHNESS.edge,
      browser: 0,
      staleOnError: 0,
    })
  })

  it(`stops serving an item hidden on another server instance ${TRAIL_FRESHNESS.data} s later, with no request in between`, async () => {
    const item = fixtureStore().trail.find(
      (i) => i.status === 'APPROVED' && i.locales.join() === 'en'
    )!
    expect(await trailIds('en')).toContain(item.id)

    // The inbox wrote the change; this instance's memory was not told.
    item.status = 'HIDDEN'
    vi.advanceTimersByTime(TRAIL_FRESHNESS.data * 1000)
    expect(await trailIds('en')).not.toContain(item.id)

    item.status = 'APPROVED'
    vi.advanceTimersByTime(TRAIL_FRESHNESS.data * 1000)
    expect(await trailIds('en')).toContain(item.id)
  })
})
