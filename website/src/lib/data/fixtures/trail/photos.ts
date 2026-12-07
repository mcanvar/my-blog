import type { CardSize } from '../../../trail/entry'
import type { PhotoCaptions, TrailItemStatus } from '../../../trail/item'
import type { Locale } from '../../../types'
import { scene, type SceneOptions } from '../scene'
import type { FixtureTrailItem } from './types'

/*
 * Google Photos items of the fixture trail. A photo shows on both trails, so its title, place and
 * alt texts are given per trail. APPROVED items are on the public trails (and counted by the e2e
 * tests); add edge cases as PENDING: the card gallery shows them, the trails never do.
 */

interface Shot {
  seed: string
  scene: Omit<SceneOptions, 'locale'>
  /** Pixel size to claim instead of the shape's, for shapes the scenes do not have. */
  size?: [number, number]
}

function shotImage(shot: Shot, locale: Locale) {
  const image = scene(shot.seed, { ...shot.scene, locale })
  return shot.size ? { ...image, width: shot.size[0], height: shot.size[1] } : image
}

interface PhotosItem {
  id: string
  occurredAt: string
  size: CardSize
  shots: Shot[]
  /**
   * Title and place per trail; the alt texts come from the scenes. Null for a fresh pick: the
   * picker gives no words, so there are none on any trail and no alt texts.
   */
  words: Record<Locale, Omit<PhotoCaptions, 'alts'>> | null
  camera: string | null
  /** Photos in the moment, when it holds more than the card shows. */
  total?: number
  status?: TrailItemStatus
}

function photos(item: PhotosItem): FixtureTrailItem {
  const { words } = item
  const captions = (locale: Locale): PhotoCaptions => ({
    title: words?.[locale].title ?? null,
    place: words?.[locale].place ?? null,
    alts: item.shots.map((shot) => shotImage(shot, locale).alt),
  })
  return {
    status: item.status ?? 'APPROVED',
    locales: ['tr', 'en'],
    ...(words ? { captions: { tr: captions('tr'), en: captions('en') } } : {}),
    entry: {
      source: 'google-photos',
      id: `google-photos:${item.id}`,
      occurredAt: item.occurredAt,
      href: null,
      ...(words ? { lang: 'tr' } : {}),
      size: item.size,
      payload: {
        title: words?.tr.title ?? null,
        place: words?.tr.place ?? null,
        photos: item.shots.map((shot) => ({
          ...shotImage(shot, 'tr'),
          ...(words ? {} : { alt: '' }),
        })),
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

    // Edge cases: the card gallery shows them, the trails do not.
    photos({
      id: 'fx-untitled',
      occurredAt: '2026-02-21T16:45:00Z',
      size: '2x1',
      shots: [{ seed: 'photo-untitled', scene: { shape: 'landscape', mood: 'night' } }],
      words: { tr: { title: null, place: null }, en: { title: null, place: null } },
      camera: 'Pixel 9 Pro · ƒ/2.2 · ISO 1600',
      status: 'PENDING',
    }),
    photos({
      id: 'fx-long-title',
      occurredAt: '2025-09-06T06:30:00Z',
      size: '1x2',
      shots: [{ seed: 'photo-long', scene: { shape: 'portrait', mood: 'mist', fog: true } }],
      words: {
        tr: {
          title:
            'Kırk yıllık yayla evinin penceresinden, sisin tam ortasında kalan Kavrun’a bakarken',
          place: 'Yukarı Kavrun Yaylası, Çamlıhemşin, Rize',
        },
        en: {
          title:
            'Looking out of a forty-year-old highland house at Kavrun, lost in the middle of the fog',
          place: 'Upper Kavrun plateau, Çamlıhemşin, Rize',
        },
      },
      camera: 'Pixel 9 Pro · ƒ/1.7 · 1/2000 s · ISO 50 · 6.9 mm · Main camera',
      status: 'PENDING',
    }),
    photos({
      id: 'fx-panorama',
      occurredAt: '2025-07-12T17:10:00Z',
      size: '2x1',
      shots: [
        { seed: 'photo-panorama', scene: { shape: 'wide', mood: 'dusk' }, size: [3600, 1200] },
      ],
      words: {
        tr: { title: 'Kaçkar silsilesi', place: 'Kavrun' },
        en: { title: 'The Kaçkar range', place: 'Kavrun' },
      },
      camera: null,
      status: 'PENDING',
    }),
    photos({
      id: 'fx-moment-two',
      occurredAt: '2025-06-01T10:00:00Z',
      size: '2x1',
      shots: [
        { seed: 'two-1', scene: { shape: 'portrait', mood: 'day' } },
        { seed: 'two-2', scene: { shape: 'landscape', mood: 'day', water: true } },
      ],
      words: {
        tr: { title: null, place: 'Ayder Yaylası' },
        en: { title: null, place: 'Ayder plateau' },
      },
      camera: null,
      status: 'PENDING',
    }),
    photos({
      id: 'fx-moment-three',
      occurredAt: '2025-05-17T08:20:00Z',
      size: '2x2',
      shots: [
        { seed: 'three-1', scene: { shape: 'portrait', mood: 'autumn' } },
        { seed: 'three-2', scene: { shape: 'square', mood: 'autumn', water: true } },
        { seed: 'three-3', scene: { shape: 'landscape', mood: 'dusk' } },
      ],
      words: {
        tr: { title: 'Avusor yolu', place: 'Avusor Yaylası, Çamlıhemşin, Rize' },
        en: { title: 'The road to Avusor', place: 'Avusor plateau, Çamlıhemşin, Rize' },
      },
      camera: null,
      status: 'PENDING',
    }),
    photos({
      id: 'fx-moment-four',
      occurredAt: '2025-04-26T12:00:00Z',
      size: '1x2',
      shots: [
        { seed: 'four-1', scene: { shape: 'landscape', mood: 'mist' } },
        { seed: 'four-2', scene: { shape: 'landscape', mood: 'day', water: true } },
        { seed: 'four-3', scene: { shape: 'landscape', mood: 'dawn' } },
        { seed: 'four-4', scene: { shape: 'landscape', mood: 'day' } },
      ],
      words: {
        tr: { title: 'Fırtına Deresi boyunca', place: 'Çamlıhemşin' },
        en: { title: 'Along the Fırtına stream', place: 'Çamlıhemşin' },
      },
      camera: null,
      status: 'PENDING',
    }),
    photos({
      id: 'fx-moment-five',
      occurredAt: '2025-03-08T15:00:00Z',
      size: '2x2',
      shots: [
        { seed: 'five-1', scene: { shape: 'portrait', mood: 'dawn' } },
        { seed: 'five-2', scene: { shape: 'portrait', mood: 'mist' } },
        { seed: 'five-3', scene: { shape: 'square', mood: 'day' } },
        { seed: 'five-4', scene: { shape: 'portrait', mood: 'dusk' } },
        { seed: 'five-5', scene: { shape: 'landscape', mood: 'night' } },
      ],
      words: { tr: { title: null, place: null }, en: { title: null, place: null } },
      camera: null,
      status: 'PENDING',
    }),
    photos({
      id: 'fx-moment-many',
      occurredAt: '2024-09-14T07:00:00Z',
      size: '2x1',
      shots: [
        { seed: 'many-1', scene: { shape: 'landscape', mood: 'dawn' } },
        { seed: 'many-2', scene: { shape: 'square', mood: 'day' } },
        { seed: 'many-3', scene: { shape: 'portrait', mood: 'mist' } },
        { seed: 'many-4', scene: { shape: 'landscape', mood: 'autumn' } },
        { seed: 'many-5', scene: { shape: 'tall', mood: 'dusk' } },
        { seed: 'many-6', scene: { shape: 'wide', mood: 'night' } },
        { seed: 'many-7', scene: { shape: 'square', mood: 'day', water: true } },
      ],
      words: {
        tr: { title: 'Kaçkar geçişi, üç gün', place: 'Kaçkar Dağları Milli Parkı' },
        en: { title: 'Crossing the Kaçkars, three days', place: 'Kaçkar Mountains National Park' },
      },
      camera: null,
      total: 9,
      status: 'PENDING',
    }),
    // A fresh pick, as the inbox first sees it: it cannot be approved until it has its words.
    photos({
      id: 'fx-just-picked',
      occurredAt: '2024-06-08T09:30:00Z',
      size: '2x1',
      shots: [
        { seed: 'picked-1', scene: { shape: 'landscape', mood: 'day', water: true } },
        { seed: 'picked-2', scene: { shape: 'portrait', mood: 'dawn' } },
        { seed: 'picked-3', scene: { shape: 'square', mood: 'mist', fog: true } },
      ],
      words: null,
      camera: 'Pixel 9 Pro · ƒ/1.7 · ISO 64',
      status: 'PENDING',
    }),
  ]
}
