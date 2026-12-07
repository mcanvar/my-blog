import type { CardSize } from '../../../trail/entry'
import type { Locale } from '../../../types'
import { scene, type SceneOptions } from '../scene'
import type { FixtureTrailItem, PhotoCaptions, TrailItemStatus } from './types'

/*
 * Google Photos items of the fixture trail. A photo shows on both trails, so its title, place and
 * alt texts are given per trail. APPROVED items are on the public trails (and counted by the e2e
 * tests); add edge cases as PENDING: the card gallery shows them, the trails never do.
 */

interface Shot {
  seed: string
  scene: Omit<SceneOptions, 'locale'>
}

interface PhotosItem {
  id: string
  occurredAt: string
  size: CardSize
  shots: Shot[]
  /** Title and place per trail; the alt texts come from the scenes. */
  words: Record<Locale, Omit<PhotoCaptions, 'alts'>>
  camera: string | null
  /** Photos in the moment, when it holds more than the card shows. */
  total?: number
  status?: TrailItemStatus
}

function photos(item: PhotosItem): FixtureTrailItem {
  const captions = (locale: Locale): PhotoCaptions => ({
    ...item.words[locale],
    alts: item.shots.map((shot) => scene(shot.seed, { ...shot.scene, locale }).alt),
  })
  return {
    status: item.status ?? 'APPROVED',
    locales: ['tr', 'en'],
    captions: { tr: captions('tr'), en: captions('en') },
    entry: {
      source: 'google-photos',
      id: `google-photos:${item.id}`,
      occurredAt: item.occurredAt,
      href: null,
      lang: 'tr',
      size: item.size,
      payload: {
        ...item.words.tr,
        photos: item.shots.map((shot) => scene(shot.seed, { ...shot.scene, locale: 'tr' })),
        total: item.total ?? item.shots.length,
        camera: item.camera,
      },
    },
  }
}

export function photosItems(): FixtureTrailItem[] {
  return [
    photos({
      id: 'fx-bulutkaya',
      occurredAt: '2026-10-04T15:20:00Z',
      size: '2x1',
      shots: [{ seed: 'photo-bulutkaya', scene: { shape: 'landscape', mood: 'day', fog: true } }],
      words: {
        tr: { title: 'Bulutkaya Yaylası', place: 'Yukarı Sırt' },
        en: { title: 'Bulutkaya Plateau', place: 'Upper Ridge' },
      },
      camera: 'Pixel 9 Pro · ƒ/1.7 · ISO 50',
    }),
    photos({
      id: 'fx-ardicli-patika',
      occurredAt: '2026-08-15T09:40:00Z',
      size: '1x2',
      shots: [
        { seed: 'photo-ardicli', scene: { shape: 'portrait', mood: 'autumn', water: false } },
      ],
      words: {
        tr: { title: 'Ardıçlı patika', place: null },
        en: { title: 'Juniper path', place: null },
      },
      camera: 'Pixel 9 Pro · ƒ/2.8 · ISO 80',
    }),
    photos({
      id: 'fx-mavigol',
      occurredAt: '2025-10-19T07:05:00Z',
      size: '1x1',
      shots: [{ seed: 'photo-mavigol', scene: { shape: 'square', mood: 'dawn', water: true } }],
      words: {
        tr: { title: null, place: 'Mavigöl kıyısı' },
        en: { title: null, place: 'Mavigöl shore' },
      },
      camera: null,
    }),
    photos({
      id: 'fx-kuzgun-sirti',
      occurredAt: '2024-08-17T11:00:00Z',
      size: '2x1',
      shots: [
        { seed: 'moment-1', scene: { shape: 'landscape', mood: 'day' } },
        { seed: 'moment-2', scene: { shape: 'portrait', mood: 'mist' } },
        { seed: 'moment-3', scene: { shape: 'square', mood: 'autumn' } },
        { seed: 'moment-4', scene: { shape: 'landscape', mood: 'dusk', water: true } },
        { seed: 'moment-5', scene: { shape: 'square', mood: 'night' } },
      ],
      words: {
        tr: { title: 'Kuzgun Sırtı yürüyüşü', place: 'Taşbaşı köyü' },
        en: { title: 'Kuzgun Ridge walk', place: 'Taşbaşı village' },
      },
      camera: null,
      total: 12,
    }),
  ]
}
