import { revalidatePath, updateTag } from 'next/cache'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/lib/auth/admin'
import { fixtureRepository } from '@/lib/data/admin/fixture-repository'
import { fixtureStore } from '@/lib/data/fixtures/store'
import type { TrailItem } from '@/lib/trail/item'
import type { TrailItemPatch } from '@/lib/trail/moderation'
import { deleteTrailItemAction, updateTrailItemAction } from './timeline'

vi.mock('next/cache', async (original) => ({
  ...(await original<typeof import('next/cache')>()),
  revalidatePath: vi.fn(),
  updateTag: vi.fn(),
}))
vi.mock('@/lib/auth/admin', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/lib/data/admin', () => ({ adminRepository: async () => fixtureRepository }))

const store = globalThis as { __blogFixtureStore?: unknown }

function item(test: (item: TrailItem) => boolean): TrailItem {
  const found = fixtureStore().trail.find(test)
  if (!found) throw new Error('No such fixture')
  return structuredClone(found)
}
const stored = (id: string) => fixtureStore().trail.find((i) => i.id === id)

describe('timeline actions', () => {
  beforeEach(() => {
    store.__blogFixtureStore = undefined
    vi.mocked(requireAdmin).mockResolvedValue({ sub: 'admin', email: 'admin@example.com' })
    vi.mocked(revalidatePath).mockClear()
    vi.mocked(updateTag).mockClear()
  })

  it('asks for an admin before anything else', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new Error('NEXT_REDIRECT'))
    const pending = item((i) => i.status === 'PENDING')
    await expect(updateTrailItemAction(pending.id, { status: 'APPROVED' })).rejects.toThrow()
    await expect(deleteTrailItemAction(pending.id)).rejects.toThrow()
    expect(stored(pending.id)).toEqual(pending)
  })

  it('refuses input it cannot read, and GONE, without touching the item', async () => {
    const pending = item((i) => i.status === 'PENDING' && i.entry.source === 'bluesky')
    for (const patch of [
      { status: 'GONE' },
      { status: 'PUBLISHED' },
      { size: '3x3' },
      { locales: [] },
      { locales: ['de'] },
      { payload: {} },
      { captions: { tr: { title: 1, place: null, alts: [] } } },
    ]) {
      expect(await updateTrailItemAction(pending.id, patch as TrailItemPatch)).toEqual({
        ok: false,
        error: 'This change is not valid.',
      })
    }
    expect(await updateTrailItemAction('', { status: 'HIDDEN' })).toMatchObject({ ok: false })
    expect(await updateTrailItemAction('bluesky:nothing', { status: 'HIDDEN' })).toEqual({
      ok: false,
      error: 'This item no longer exists.',
    })
    expect(stored(pending.id)).toEqual(pending)
    expect(updateTag).not.toHaveBeenCalled()
  })

  it('refuses what the rules refuse, with their reasons', async () => {
    const photo = item(
      (i) =>
        i.status === 'PENDING' &&
        i.entry.source === 'google-photos' &&
        i.entry.payload.photos.length === 2 &&
        i.captions !== undefined
    )
    const tr = photo.captions!.tr!
    const result = await updateTrailItemAction(photo.id, {
      status: 'APPROVED',
      captions: { tr: { ...tr, alts: [tr.alts[0]!, ' '] } },
    })
    expect(result).toEqual({ ok: false, error: 'Turkish trail: photo 2 needs an alt text.' })
    const size = await updateTrailItemAction(photo.id, { size: '1x1' })
    expect(size).toMatchObject({ ok: false, error: expect.stringMatching(/does not come in/) })
    expect(stored(photo.id)).toEqual(photo)
  })

  it('refuses to approve an item it cannot read, with the rules’ reason, and can hide it', async () => {
    const photo = item((i) => i.status === 'PENDING' && i.entry.source === 'google-photos')
    const stored = fixtureStore().trail.find((i) => i.id === photo.id)!
    stored.entry = { ...stored.entry, payload: { title: 'x' } } as TrailItem['entry']
    expect(await updateTrailItemAction(photo.id, { status: 'APPROVED' })).toEqual({
      ok: false,
      error:
        "This item's stored content cannot be read (its list of photos is missing), so it cannot be approved. Hide it or delete it, then add it again from its source.",
    })
    expect(await updateTrailItemAction(photo.id, { status: 'HIDDEN' })).toEqual({ ok: true })
    expect(fixtureStore().trail.find((i) => i.id === photo.id)?.status).toBe('HIDDEN')
    expect(updateTag).not.toHaveBeenCalled()
  })

  it('refreshes the trails an item joins or leaves, and nothing for a change nobody sees', async () => {
    const pending = item(
      (i) =>
        i.status === 'PENDING' &&
        i.entry.source === 'bluesky' &&
        i.locales.join() === 'en' &&
        i.entry.payload.images.length === 0 &&
        !i.entry.payload.external
    )
    const other = pending.entry.size === '1x1' ? '2x1' : '1x1'
    expect(await updateTrailItemAction(pending.id, { size: other })).toEqual({ ok: true })
    expect(stored(pending.id)?.entry.size).toBe(other)
    expect(updateTag).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()

    expect(await updateTrailItemAction(pending.id, { status: 'APPROVED' })).toEqual({ ok: true })
    expect(stored(pending.id)?.status).toBe('APPROVED')
    expect(updateTag).toHaveBeenCalledWith('trail')
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([
      ['/en'],
      ['/[locale]/page/[page]', 'page'],
    ])

    vi.mocked(revalidatePath).mockClear()
    expect(await updateTrailItemAction(pending.id, { locales: ['tr'] })).toEqual({ ok: true })
    expect(vi.mocked(revalidatePath).mock.calls).toEqual([
      ['/tr'],
      ['/en'],
      ['/[locale]/page/[page]', 'page'],
    ])
  })

  it('deletes, refreshing the trails only for an approved item', async () => {
    const pending = item((i) => i.status === 'PENDING')
    expect(await deleteTrailItemAction(pending.id)).toEqual({ ok: true })
    expect(stored(pending.id)).toBeUndefined()
    expect(updateTag).not.toHaveBeenCalled()

    const approved = item((i) => i.status === 'APPROVED' && i.locales.length === 2)
    expect(await deleteTrailItemAction(approved.id)).toEqual({ ok: true })
    expect(stored(approved.id)).toBeUndefined()
    expect(updateTag).toHaveBeenCalledWith('trail')
    expect(revalidatePath).toHaveBeenCalledWith('/tr')
    expect(revalidatePath).toHaveBeenCalledWith('/en')

    expect(await deleteTrailItemAction(approved.id)).toEqual({ ok: true })
  })
})
