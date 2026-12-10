import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSettings } from '../../site'
import { remoteMedia } from '../../trail/copies'
import type { TrailItem } from '../../trail/item'
import { TrailItemChangeRefused } from '../../trail/moderation'
import { buildFixtureTrail } from '../fixtures/trail'
import { amplifyRepository as repo } from './amplify-repository'

/** The generated admin client, as far as the trail item methods use it. */
const ExternalItem = vi.hoisted(() => ({
  listExternalItemsByStatus: vi.fn(),
  get: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
}))
vi.mock('../../amplify/server', () => ({ adminClient: () => ({ models: { ExternalItem } }) }))

const items = buildFixtureTrail(defaultSettings)
const post = items.find((i) => i.entry.source === 'bluesky' && i.status === 'PENDING')!
const photo = items.find((i) => i.entry.source === 'google-photos' && i.status === 'PENDING')!

/** A row as the API returns it: AWSJSON fields arrive as JSON text. */
function apiRow(item: TrailItem, change: Record<string, unknown> = {}) {
  return {
    id: item.id,
    source: item.entry.source,
    externalId: item.id.split(':')[1],
    status: item.status,
    occurredAt: item.entry.occurredAt,
    url: item.entry.href,
    lang: item.entry.lang ?? null,
    size: item.entry.size,
    locales: item.locales,
    payload: JSON.stringify(item.entry.payload),
    captions: item.captions ? JSON.stringify(item.captions) : null,
    approvedAt: item.approvedAt,
    syncedAt: item.syncedAt,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    ...change,
  }
}

describe('Amplify repository: trail items', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('lists one status newest first, through every page, and skips unreadable rows', async () => {
    ExternalItem.listExternalItemsByStatus
      .mockResolvedValueOnce({ data: [apiRow(post)], nextToken: 'page-2' })
      .mockResolvedValueOnce({
        data: [apiRow(photo, { payload: photo.entry.payload }), apiRow(post, { payload: '{' })],
        nextToken: null,
      })
    expect(await repo.listTrailItems('PENDING')).toEqual([post, photo])
    const calls = ExternalItem.listExternalItemsByStatus.mock.calls
    expect(calls).toEqual([
      [
        { status: 'PENDING' },
        expect.objectContaining({ sortDirection: 'DESC', nextToken: undefined }),
      ],
      [
        { status: 'PENDING' },
        expect.objectContaining({ sortDirection: 'DESC', nextToken: 'page-2' }),
      ],
    ])
  })

  it('counts a status through every page, fetching ids only', async () => {
    ExternalItem.listExternalItemsByStatus
      .mockResolvedValueOnce({ data: [{ id: 'a' }, { id: 'b' }], nextToken: 't' })
      .mockResolvedValueOnce({ data: [{ id: 'c' }], nextToken: null })
    expect(await repo.countTrailItems('APPROVED')).toBe(3)
    expect(ExternalItem.listExternalItemsByStatus).toHaveBeenLastCalledWith(
      { status: 'APPROVED' },
      expect.objectContaining({ selectionSet: ['id'], nextToken: 't' })
    )
  })

  it('gets one item, or null', async () => {
    ExternalItem.get.mockResolvedValueOnce({ data: apiRow(photo) })
    expect(await repo.getTrailItem(photo.id)).toEqual(photo)
    expect(ExternalItem.get).toHaveBeenCalledWith({ id: photo.id })
    ExternalItem.get.mockResolvedValueOnce({ data: null })
    expect(await repo.getTrailItem('bluesky:nothing')).toBeNull()
  })

  it('writes only what the checked change sets, with captions as JSON text', async () => {
    ExternalItem.get.mockResolvedValue({ data: apiRow(photo) })
    ExternalItem.update.mockResolvedValue({ data: {} })
    const en = { title: ' Avusor ', place: null, alts: photo.captions!.en!.alts }
    await repo.updateTrailItem(photo.id, { status: 'APPROVED', captions: { en } })
    const [input] = ExternalItem.update.mock.calls[0]!
    expect(Object.keys(input).sort()).toEqual(['approvedAt', 'captions', 'id', 'status'])
    expect(input).toMatchObject({ id: photo.id, status: 'APPROVED' })
    expect(Date.parse(input.approvedAt)).not.toBeNaN()
    expect(JSON.parse(input.captions)).toEqual({
      tr: photo.captions!.tr,
      en: { ...en, title: 'Avusor' },
    })

    await repo.updateTrailItem(post.id, { size: '2x1', locales: ['tr', 'en'], lang: null })
    expect(ExternalItem.update.mock.calls[1]![0]).toEqual({
      id: post.id,
      size: '2x1',
      locales: ['tr', 'en'],
      lang: null,
    })
  })

  it('writes the copies as JSON text, the recorded ones kept, with the approval in one update', async () => {
    const remote = items.find((i) => i.id === 'bluesky:3m7eremoteim2')!
    const media = remoteMedia(remote.entry).media
    const avatar = { src: '/media/trail/bluesky/avatars/a-128x128.webp', width: 128, height: 128 }
    const recorded = { [media[0]!.key]: avatar }
    ExternalItem.get.mockResolvedValue({
      data: apiRow(remote, { copies: JSON.stringify(recorded) }),
    })
    ExternalItem.update.mockResolvedValue({ data: {} })
    const added = Object.fromEntries(
      media.map((m) => [
        m.key,
        { src: `/media/trail/bluesky/2026/${m.role}-640x480.webp`, width: 640, height: 480 },
      ])
    )
    await repo.updateTrailItem(remote.id, { status: 'APPROVED', copies: added })
    expect(ExternalItem.update).toHaveBeenCalledTimes(1)
    const [input] = ExternalItem.update.mock.calls[0]!
    expect(Object.keys(input).sort()).toEqual(['approvedAt', 'copies', 'id', 'status'])
    expect(JSON.parse(input.copies)).toEqual({ ...added, ...recorded })
  })

  it('writes nothing when the change is refused or the item is missing', async () => {
    ExternalItem.get.mockResolvedValueOnce({ data: apiRow(post) })
    const change = repo.updateTrailItem(post.id, { status: 'GONE' })
    await expect(change).rejects.toBeInstanceOf(TrailItemChangeRefused)
    ExternalItem.get.mockResolvedValueOnce({ data: null })
    await expect(repo.updateTrailItem('bluesky:nothing', { status: 'HIDDEN' })).rejects.toThrow(
      'Trail item not found'
    )
    expect(ExternalItem.update).not.toHaveBeenCalled()
  })

  it('hides an item it cannot read, but never approves it or writes its size', async () => {
    for (const payload of ['{}', '{"photos": "a.webp"}', JSON.stringify({ photos: { 0: {} } })]) {
      ExternalItem.get.mockResolvedValue({ data: apiRow(photo, { payload, captions: '"text"' }) })
      ExternalItem.update.mockResolvedValue({ data: {} })
      expect(await repo.getTrailItem(photo.id)).toMatchObject({ id: photo.id, status: 'PENDING' })

      const approve = repo.updateTrailItem(photo.id, { status: 'APPROVED' })
      await expect(approve).rejects.toBeInstanceOf(TrailItemChangeRefused)
      await expect(approve).rejects.toMatchObject({
        reasons: [
          "This item's stored content cannot be read (its list of photos is missing), so it cannot be approved. Hide it or delete it, then add it again from its source.",
        ],
      })
      await expect(repo.updateTrailItem(photo.id, { size: '2x1' })).rejects.toBeInstanceOf(
        TrailItemChangeRefused
      )
      expect(ExternalItem.update).not.toHaveBeenCalled()

      await repo.updateTrailItem(photo.id, { status: 'HIDDEN' })
      expect(ExternalItem.update).toHaveBeenCalledWith({ id: photo.id, status: 'HIDDEN' })
      ExternalItem.update.mockClear()
    }
  })

  it('reports API errors with the operation that failed', async () => {
    ExternalItem.get.mockResolvedValueOnce({ data: null, errors: [{ message: 'Not Authorized' }] })
    await expect(repo.getTrailItem(post.id)).rejects.toThrow('getTrailItem: Not Authorized')
    ExternalItem.get.mockResolvedValueOnce({ data: apiRow(post) })
    ExternalItem.update.mockResolvedValueOnce({ data: null, errors: [{ message: 'Conflict' }] })
    await expect(repo.updateTrailItem(post.id, { status: 'HIDDEN' })).rejects.toThrow(
      'updateTrailItem: Conflict'
    )
    ExternalItem.listExternalItemsByStatus.mockResolvedValueOnce({
      data: [],
      errors: [{ message: 'Throttled' }],
    })
    await expect(repo.listTrailItems('PENDING')).rejects.toThrow('listTrailItems: Throttled')
  })

  it('deletes by id', async () => {
    ExternalItem.delete.mockResolvedValueOnce({ data: { id: post.id } })
    await repo.deleteTrailItem(post.id)
    expect(ExternalItem.delete).toHaveBeenCalledWith({ id: post.id })
  })
})
