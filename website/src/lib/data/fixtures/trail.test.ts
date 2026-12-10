import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { yearOf } from '../../format'
import { defaultSettings } from '../../site'
import type { ExternalEntry, PhotosEntry } from '../../trail/entry'
import { LOCALES } from '../../types'
import { getTrailPage } from '../public'
import { scene } from './scene'
import { buildFixtureTrail, publicTrailEntries, trailItemsFor } from './trail'

const items = buildFixtureTrail(defaultSettings)

function kinds(entries: ExternalEntry[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const entry of entries) {
    let kind: string = entry.source
    if (entry.source === 'bluesky') {
      const p = entry.payload
      kind += p.images.length
        ? `:images-${p.images.length}`
        : p.video
          ? ':video'
          : p.external
            ? ':link'
            : p.quote
              ? ':quote'
              : p.threadMore
                ? ':thread'
                : ':text'
    }
    if (entry.source === 'youtube') kind += `:${entry.payload.kind}`
    if (entry.source === 'google-photos') kind += entry.payload.photos.length > 1 ? ':moment' : ''
    counts[kind] = (counts[kind] ?? 0) + 1
  }
  return counts
}

describe('fixture trail', () => {
  const tr = publicTrailEntries(items, 'tr')
  const en = publicTrailEntries(items, 'en')

  it('never shows an item that is not approved, and shows each only on its own trails', async () => {
    // The pages /api/trail serves come from the fixture store, whatever backend is configured.
    vi.stubEnv('BLOG_DATA_SOURCE', 'fixtures')
    onTestFinished(() => {
      vi.unstubAllEnvs()
    })
    const notApproved = new Set(
      items.filter((item) => item.status !== 'APPROVED').map((item) => item.entry.id)
    )
    expect(notApproved.size).toBeGreaterThan(0)
    const byId = new Map(items.map((item) => [item.entry.id, item]))
    for (const locale of LOCALES) {
      const { totalPages } = await getTrailPage(locale, 1)
      const pages = await Promise.all(
        Array.from({ length: totalPages }, (_, i) => getTrailPage(locale, i + 1))
      )
      const served = pages.flatMap((page) => page.items).filter((entry) => entry.source !== 'post')
      for (const entry of [...publicTrailEntries(items, locale), ...served]) {
        expect(notApproved.has(entry.id), entry.id).toBe(false)
        expect(byId.get(entry.id)?.locales, entry.id).toContain(locale)
      }
      expect(served.map((entry) => entry.id).sort()).toEqual(
        publicTrailEntries(items, locale)
          .map((entry) => entry.id)
          .sort()
      )
    }
  })

  it('gives each trail entries in its own language; photos show on both', () => {
    expect(tr.filter((e) => e.lang && e.lang !== 'tr')).toEqual([])
    expect(en.filter((e) => e.lang && e.lang !== 'en')).toEqual([])
    const photosTr = tr.filter((e) => e.source === 'google-photos').map((e) => e.id)
    expect(en.filter((e) => e.source === 'google-photos').map((e) => e.id)).toEqual(photosTr)
  })

  it('filters by status and locale, not by anything else', () => {
    const entry = items[0]!.entry
    const one = (status: 'APPROVED' | 'PENDING' | 'HIDDEN', locales: ('tr' | 'en')[]) => [
      { status, locales, entry },
    ]
    expect(publicTrailEntries(one('APPROVED', ['tr']), 'tr')).toEqual([entry])
    expect(publicTrailEntries(one('APPROVED', ['tr']), 'en')).toEqual([])
    expect(publicTrailEntries(one('APPROVED', ['tr', 'en']), 'en')).toEqual([entry])
    expect(publicTrailEntries(one('PENDING', ['tr', 'en']), 'tr')).toEqual([])
    expect(publicTrailEntries(one('HIDDEN', ['tr', 'en']), 'en')).toEqual([])
  })

  it('gives the admin every item of a trail, in any status', () => {
    const all = trailItemsFor(items, 'tr')
    expect(all.map((item) => item.status)).toEqual(
      expect.arrayContaining(['APPROVED', 'PENDING', 'HIDDEN'])
    )
    const approved = all.filter((item) => item.status === 'APPROVED').map((item) => item.entry)
    expect(approved.map((entry) => entry.id)).toEqual(tr.map((entry) => entry.id))
    // As stored, but a visitor gets the copies of images that are still at Bluesky or YouTube.
    const remote = (entry: unknown) =>
      /(?:cdn|video)\.bsky\.app|i\.ytimg\.com|yt3\.ggpht\.com/.test(JSON.stringify(entry))
    expect(approved.some(remote)).toBe(true)
    approved.forEach((entry, i) => {
      if (remote(entry)) expect(remote(tr[i]), entry.id).toBe(false)
      else expect(tr[i]).toEqual(entry)
    })
  })

  it('gives photos the words of the trail they are on', () => {
    for (const [locale, other] of [
      ['tr', 'en'],
      ['en', 'tr'],
    ] as const) {
      const foreign = new Set(
        items.flatMap((item) => {
          const words = item.captions?.[other]
          return words ? [words.title, words.place, ...words.alts].filter(Boolean) : []
        })
      )
      const photos = publicTrailEntries(items, locale).filter(
        (entry): entry is PhotosEntry => entry.source === 'google-photos'
      )
      expect(photos).toHaveLength(4)
      for (const photo of photos) {
        expect(photo.lang).toBe(locale)
        const { title, place, photos: shots } = photo.payload
        const texts = [title, place, ...shots.map((shot) => shot.alt)].filter(Boolean)
        for (const text of texts) expect(foreign.has(text), text!).toBe(false)
        for (const shot of shots) {
          expect(shot.alt).toMatch(locale === 'tr' ? /^Çizim: / : /^Illustration /)
        }
      }
    }
  })

  it('has the planned mix on each trail', () => {
    expect(kinds(tr)).toEqual({
      'bluesky:text': 2,
      'bluesky:video': 1,
      'bluesky:link': 1,
      'bluesky:images-1': 1,
      'bluesky:images-3': 1,
      'bluesky:quote': 1,
      'bluesky:thread': 1,
      'youtube:short': 2,
      'youtube:video': 1,
      'google-maps': 3,
      'google-photos': 3,
      'google-photos:moment': 1,
    })
    expect(kinds(en)).toEqual({
      'bluesky:text': 1,
      'bluesky:link': 1,
      'bluesky:images-1': 1,
      'youtube:short': 2,
      'youtube:video': 1,
      'google-maps': 1,
      'google-photos': 3,
      'google-photos:moment': 1,
    })
    expect([...new Set(tr.map((e) => yearOf(e.occurredAt)))]).toEqual(
      expect.arrayContaining([2026, 2025, 2024])
    )
    expect(tr.some((e) => yearOf(e.occurredAt) === 2022)).toBe(false)
  })

  it('links only to https and keeps ids unique', () => {
    const ids = items.map((item) => item.entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const { entry } of items) {
      if (entry.href !== null) expect(entry.href).toMatch(/^https:\/\//)
    }
  })
})

describe('scene', () => {
  it('is deterministic, small and described', () => {
    for (const shape of ['landscape', 'portrait', 'square', 'tall', 'wide', 'video'] as const) {
      for (let seed = 0; seed < 40; seed++) {
        const image = scene(`s${seed}`, { shape })
        expect(image).toEqual(scene(`s${seed}`, { shape }))
        expect(image.src.startsWith('data:image/svg+xml,')).toBe(true)
        expect(image.src.length).toBeLessThan(1600)
        expect(image.alt).toMatch(/^Illustration of mountain ridges/)
      }
    }
    expect(scene('a', { locale: 'tr' }).alt).toMatch(/^Çizim: /)
    expect(scene('a').src).not.toBe(scene('b').src)
  })
})
