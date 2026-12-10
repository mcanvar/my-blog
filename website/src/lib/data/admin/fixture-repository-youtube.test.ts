import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { missingCopies } from '../../trail/copies'
import { NO_KEY } from '../../trail/sources/youtube/channel'
import { fixtureStore } from '../fixtures/store'
import { FIXTURE_YOUTUBE_CHANNEL } from '../fixtures/trail/youtube'
import { fixtureRepository as repo } from './fixture-repository'

/* YouTube with fixtures: the invented channel, served by `fixtures/youtube-api.ts`. */

const store = globalThis as typeof globalThis & { __blogFixtureStore?: unknown }
const CUTOFF = '2026-11-01T00:00:00.000Z'

async function connect(cutoff = CUTOFF) {
  const lookup = await repo.lookUpYouTubeChannel('https://www.youtube.com/@mcanvar')
  if (!lookup.ok) throw new Error(lookup.error)
  await repo.saveSourceSettings('youtube', {
    enabled: true,
    settings: { ...lookup.channel, cutoff, defaultLang: 'tr' },
  })
  return lookup.channel
}

describe('fixture repository: YouTube', () => {
  beforeEach(() => {
    vi.stubEnv('BLOG_DATA_SOURCE', 'fixtures')
    delete store.__blogFixtureStore
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('starts not connected, and finds the invented channel by its address, handle or id', async () => {
    expect(await repo.getSourceState('youtube')).toMatchObject({ settings: null, enabled: false })
    const channel = {
      channelId: FIXTURE_YOUTUBE_CHANNEL,
      handle: '@mcanvar',
      name: 'Mevlüt Canvar',
    }
    for (const query of [
      'https://www.youtube.com/@mcanvar',
      'youtube.com/@mcanvar/shorts',
      '@mcanvar',
      'mcanvar',
      FIXTURE_YOUTUBE_CHANNEL,
      `https://www.youtube.com/channel/${FIXTURE_YOUTUBE_CHANNEL}`,
    ]) {
      expect(await repo.lookUpYouTubeChannel(query), query).toEqual({ ok: true, channel })
    }
    expect(await repo.lookUpYouTubeChannel('@someoneelse')).toEqual({
      ok: false,
      reason: 'not-found',
      error: 'YouTube has no channel at this address.',
    })
  })

  it('says no key is set, and asks nothing, while the function has none', async () => {
    await connect()
    fixtureStore().secrets.youtube = null
    expect(await repo.lookUpYouTubeChannel('@mcanvar')).toEqual({
      ok: false,
      reason: 'no-key',
      error: NO_KEY,
    })
    const before = await repo.countTrailItems('PENDING')
    expect(await repo.syncSource('youtube')).toEqual({
      source: 'youtube',
      ran: false,
      result: null,
      error: NO_KEY,
    })
    expect(await repo.getSourceState('youtube')).toMatchObject({ lastError: NO_KEY })
    expect(await repo.countTrailItems('PENDING')).toBe(before)
    // Bluesky does not need one.
    expect(await repo.syncSource('bluesky')).toMatchObject({ ran: true, error: null })
  })

  it('syncs the invented channel with the real sync: Shorts and videos arrive pending', async () => {
    await connect()
    const before = await repo.countTrailItems('PENDING')
    const first = await repo.syncSource('youtube')
    expect(first).toMatchObject({
      ran: true,
      error: null,
      result: {
        new: 6,
        unchanged: 0,
        skipped: { 'before-cutoff': 3, unavailable: 1, upcoming: 1, 'made-for-kids': 1 },
        caughtUp: true,
        quota: 4,
      },
    })
    expect(await repo.countTrailItems('PENDING')).toBe(before + 6)
    const synced = (await repo.listTrailItems('PENDING')).filter((i) =>
      i.id.startsWith('youtube:fx')
    )
    expect(
      synced.map((i) => [i.id, i.entry.source === 'youtube' && i.entry.payload.kind, i.locales])
    ).toEqual([
      ['youtube:fxShortTr01', 'short', ['tr']],
      ['youtube:fxVideoEn01', 'video', ['en']],
      ['youtube:fxShortNoFr', 'short', ['en']],
      ['youtube:fxShortNoLa', 'short', ['tr']],
      ['youtube:fxVideoTr01', 'video', ['tr']],
      ['youtube:fxShortTr02', 'short', ['tr']],
    ])
    for (const item of synced) {
      expect(item.copies).toBeUndefined()
      expect(missingCopies(item.entry, item.copies)?.map((m) => m.role)).toEqual([
        'avatar',
        item.entry.source === 'youtube' && item.entry.payload.kind === 'short'
          ? 'frame'
          : 'thumbnail',
      ])
    }
    const again = await repo.syncSource('youtube')
    expect(again.result).toMatchObject({ new: 0, updated: 0, unchanged: 6, quota: 4 })
  })

  it('keeps the owner’s Short or video through later syncs', async () => {
    await connect()
    await repo.syncSource('youtube')
    await repo.updateTrailItem('youtube:fxShortNoLa', { kind: 'video' })
    const corrected = await repo.getTrailItem('youtube:fxShortNoLa')
    expect(corrected?.entry).toMatchObject({
      href: 'https://www.youtube.com/watch?v=fxShortNoLa',
      size: '2x2',
      payload: { kind: 'video', frame: null },
    })
    const again = await repo.syncSource('youtube')
    expect(again.result).toMatchObject({ new: 0, updated: 0, unchanged: 6 })
    expect(await repo.getTrailItem('youtube:fxShortNoLa')).toEqual(corrected)
  })
})
