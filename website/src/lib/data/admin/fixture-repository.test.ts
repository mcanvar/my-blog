import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TrailItemChangeRefused } from '../../trail/moderation'
import { fixtureStore } from '../fixtures/store'
import { getExternalEntries } from '../public'
import { fixtureRepository as repo } from './fixture-repository'

const store = globalThis as typeof globalThis & { __blogFixtureStore?: unknown }

const ids = async (locale: 'tr' | 'en') => (await getExternalEntries(locale)).map((e) => e.id)

describe('fixture repository: trail items', () => {
  beforeEach(() => {
    // The public reader serves the fixture store whatever backend is configured.
    vi.stubEnv('BLOG_DATA_SOURCE', 'fixtures')
    delete store.__blogFixtureStore
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('lists and counts each status, newest first', async () => {
    const all = fixtureStore().trail
    for (const status of ['PENDING', 'APPROVED', 'HIDDEN', 'GONE'] as const) {
      const listed = await repo.listTrailItems(status)
      expect(listed.map((i) => i.id).sort()).toEqual(
        all
          .filter((i) => i.status === status)
          .map((i) => i.id)
          .sort()
      )
      expect(await repo.countTrailItems(status)).toBe(listed.length)
      const times = listed.map((i) => Date.parse(i.entry.occurredAt))
      expect(times).toEqual([...times].sort((a, b) => b - a))
    }
    expect(await repo.countTrailItems('PENDING')).toBeGreaterThan(0)
  })

  it('finds an item by id', async () => {
    const [first] = await repo.listTrailItems('APPROVED')
    expect(await repo.getTrailItem(first!.id)).toEqual(first)
    expect(await repo.getTrailItem('bluesky:nothing')).toBeNull()
  })

  it('puts an approved item on its trails, and takes a hidden one off', async () => {
    const pending = (await repo.listTrailItems('PENDING')).find(
      (i) => i.entry.source === 'bluesky'
    )!
    const [locale] = pending.locales
    expect(await ids(locale!)).not.toContain(pending.id)

    await repo.updateTrailItem(pending.id, { status: 'APPROVED' })
    const approved = await repo.getTrailItem(pending.id)
    expect(approved?.status).toBe('APPROVED')
    expect(approved?.approvedAt).toEqual(expect.any(String))
    expect(await ids(locale!)).toContain(pending.id)
    expect(await repo.countTrailItems('PENDING')).toBe(
      fixtureStore().trail.filter((i) => i.status === 'PENDING').length
    )

    await repo.updateTrailItem(pending.id, { status: 'HIDDEN' })
    expect(await ids(locale!)).not.toContain(pending.id)
  })

  it('moves an item between trails', async () => {
    const photo = (await repo.listTrailItems('APPROVED')).find(
      (i) => i.entry.source === 'google-photos'
    )!
    expect(await ids('en')).toContain(photo.id)
    await repo.updateTrailItem(photo.id, { locales: ['tr'] })
    expect(await ids('en')).not.toContain(photo.id)
    expect(await ids('tr')).toContain(photo.id)
  })

  it('refuses a change the rules refuse and leaves the item as it was', async () => {
    const photo = (await repo.listTrailItems('PENDING')).find(
      (i) => i.entry.source === 'google-photos'
    )!
    const before = structuredClone(photo)
    const change = repo.updateTrailItem(photo.id, {
      status: 'APPROVED',
      captions: { en: { title: null, place: null, alts: [] } },
    })
    await expect(change).rejects.toBeInstanceOf(TrailItemChangeRefused)
    await expect(change).rejects.toMatchObject({
      reasons: [expect.stringMatching(/^English trail: .*needs an alt text/)],
    })
    expect(await repo.getTrailItem(photo.id)).toEqual(before)
    await expect(repo.updateTrailItem(photo.id, { status: 'GONE' })).rejects.toThrow('GONE is set')
    await expect(repo.updateTrailItem('bluesky:nothing', { status: 'HIDDEN' })).rejects.toThrow(
      'Trail item not found'
    )
  })

  it('deletes an item', async () => {
    const [first] = await repo.listTrailItems('APPROVED')
    await repo.deleteTrailItem(first!.id)
    expect(await repo.getTrailItem(first!.id)).toBeNull()
    expect(await ids('tr')).not.toContain(first!.id)
    expect(await ids('en')).not.toContain(first!.id)
  })
})
