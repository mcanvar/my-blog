import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { missingCopies } from '../../trail/copies'
import type { TrailItem } from '../../trail/item'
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
    const pendingBluesky = (await repo.listTrailItems('PENDING')).filter(
      (i) => i.entry.source === 'bluesky'
    )
    // One whose images are all on the site, one whose images are still at Bluesky.
    const pending = pendingBluesky.find((i) => missingCopies(i.entry, i.copies)?.length === 0)!
    const remote = pendingBluesky.find((i) => missingCopies(i.entry, i.copies)?.length)!
    await expect(repo.updateTrailItem(remote.id, { status: 'APPROVED' })).rejects.toThrow(
      /^Change refused: Not copied to the site yet: /
    )
    expect((await repo.getTrailItem(remote.id))?.status).toBe('PENDING')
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

  it('can hide, pend or delete an item it cannot read, but never approves or shows it', async () => {
    const photo = (await repo.listTrailItems('APPROVED')).find(
      (i) => i.entry.source === 'google-photos'
    )!
    const store = fixtureStore()
    const broken = (id: string, payload: unknown, status: TrailItem['status'] = 'PENDING') => {
      const item = {
        ...structuredClone(photo),
        id,
        status,
        entry: { ...photo.entry, id, payload },
      } as TrailItem
      store.trail.push(item)
      return item
    }
    const noPhotos = broken('google-photos:no-photos', { title: 'x' })
    const photosText = broken('google-photos:photos-text', { photos: 'a.webp' })
    const approved = broken('google-photos:approved-broken', {}, 'APPROVED')
    const junkCaptions = broken('google-photos:junk-captions', photo.entry.payload)
    junkCaptions.captions = 'text' as never

    for (const item of [noPhotos, photosText]) {
      const approve = repo.updateTrailItem(item.id, { status: 'APPROVED' })
      await expect(approve).rejects.toBeInstanceOf(TrailItemChangeRefused)
      await expect(approve).rejects.toMatchObject({
        reasons: [expect.stringMatching(/^This item's stored content cannot be read \(its list/)],
      })
      await expect(repo.updateTrailItem(item.id, { size: '2x1' })).rejects.toThrow(
        'its size cannot be changed'
      )
      await repo.updateTrailItem(item.id, { status: 'HIDDEN' })
      expect((await repo.getTrailItem(item.id))?.status).toBe('HIDDEN')
      await repo.updateTrailItem(item.id, { status: 'PENDING' })
      expect((await repo.getTrailItem(item.id))?.status).toBe('PENDING')
      await repo.deleteTrailItem(item.id)
      expect(await repo.getTrailItem(item.id)).toBeNull()
    }
    await expect(repo.updateTrailItem(junkCaptions.id, { status: 'APPROVED' })).rejects.toThrow(
      'the photo needs its title, place and alt text for this trail'
    )

    // An unreadable item stored as approved lists and counts, and no trail shows it.
    expect((await repo.listTrailItems('APPROVED')).map((i) => i.id)).toContain(approved.id)
    for (const locale of ['tr', 'en'] as const) expect(await ids(locale)).not.toContain(approved.id)
    await repo.updateTrailItem(approved.id, { status: 'HIDDEN' })
    expect((await repo.getTrailItem(approved.id))?.status).toBe('HIDDEN')
  })

  it('deletes an item', async () => {
    const [first] = await repo.listTrailItems('APPROVED')
    await repo.deleteTrailItem(first!.id)
    expect(await repo.getTrailItem(first!.id)).toBeNull()
    expect(await ids('tr')).not.toContain(first!.id)
    expect(await ids('en')).not.toContain(first!.id)
  })
})
