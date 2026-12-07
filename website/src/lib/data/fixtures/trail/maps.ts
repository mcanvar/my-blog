import { scene } from '../scene'
import type { FixturePeople, FixtureTrailItem } from './types'

/*
 * Google Maps reviews of the fixture trail. Places are invented. APPROVED items are on the public
 * trails (and counted by the e2e tests); add edge cases as PENDING: the card gallery shows them,
 * the trails never do.
 */

export function mapsItems({ reviewer }: FixturePeople): FixtureTrailItem[] {
  return [
    // ---- Turkish trail
    {
      status: 'APPROVED',
      locales: ['tr'],
      entry: {
        source: 'google-maps',
        id: 'google-maps:fx-bulutkaya-dag-evi',
        occurredAt: '2026-09-28T18:10:00Z',
        href: 'https://maps.app.goo.gl/fxBulutkayaDagEvi',
        lang: 'tr',
        size: '1x2',
        payload: {
          place: { name: 'Bulutkaya Dağ Evi', category: 'Dağ evi', locality: 'Yukarı Sırt' },
          reviewer,
          rating: 5,
          text: 'Bulutların üstünde uyandık. Ortak salonda hiç bitmeyen çay, odun sobası ve her patikayı bilen ev sahipleri. Son 6 km’lik yol bozuk; yüksek bir araçla gelin ya da yürüyün.',
          aspects: [
            { label: 'Odalar', rating: 5 },
            { label: 'Hizmet', rating: 5 },
            { label: 'Konum', rating: 5 },
          ],
          photos: [
            scene('maps-lodge-1', { shape: 'square', mood: 'dawn', locale: 'tr' }),
            scene('maps-lodge-2', { shape: 'square', mood: 'mist', locale: 'tr' }),
          ],
          likes: 12,
        },
      },
    },
    {
      status: 'APPROVED',
      locales: ['tr'],
      entry: {
        source: 'google-maps',
        id: 'google-maps:fx-cinaralti-kahve',
        occurredAt: '2025-09-06T14:00:00Z',
        href: 'https://maps.app.goo.gl/fxCinaraltiKahve',
        lang: 'tr',
        size: '1x1',
        payload: {
          place: { name: 'Çınaraltı Kahve', category: 'Kahve dükkanı', locality: 'Eski Çarşı' },
          reviewer,
          rating: 4,
          text: 'Sade bir flat white, hızlı Wi-Fi ve her masada priz. Akşam altıdan sonra kalabalık ve gürültülü oluyor.',
          aspects: [],
          photos: [],
          likes: 3,
        },
      },
    },
    {
      status: 'APPROVED',
      locales: ['tr'],
      entry: {
        source: 'google-maps',
        id: 'google-maps:fx-yol-ustu-lokanta',
        occurredAt: '2024-10-09T13:20:00Z',
        href: 'https://maps.app.goo.gl/fxYolUstuLokanta',
        lang: 'tr',
        size: '1x1',
        payload: {
          place: { name: 'Yol Üstü Lokanta', category: 'Lokanta', locality: 'Eski Geçit' },
          reviewer,
          rating: 2,
          text: 'Manzara güzel, çorba soğuk geldi.',
          aspects: [],
          photos: [],
          likes: 0,
        },
      },
    },

    // ---- English trail
    {
      status: 'APPROVED',
      locales: ['en'],
      entry: {
        source: 'google-maps',
        id: 'google-maps:fx-hillside-bakery',
        occurredAt: '2025-08-02T12:00:00Z',
        href: 'https://maps.app.goo.gl/fxHillsideBakery',
        lang: 'en',
        size: '1x1',
        payload: {
          place: { name: 'Hillside Bakery', category: 'Bakery', locality: 'Old Harbour' },
          reviewer,
          rating: 5,
          text: 'Sourdough still warm at 8 am and a window seat over the harbour. Cash only, and worth the queue.',
          aspects: [
            { label: 'Food', rating: 5 },
            { label: 'Service', rating: 4 },
            { label: 'Atmosphere', rating: 5 },
          ],
          photos: [],
          likes: 4,
        },
      },
    },

    // ---- Edge cases for the card gallery, on both trails so each shows under both interfaces
    {
      status: 'PENDING',
      locales: ['tr', 'en'],
      entry: {
        source: 'google-maps',
        id: 'google-maps:fx-edge-one-star',
        occurredAt: '2026-03-14T09:30:00Z',
        href: 'https://maps.app.goo.gl/fxEdgeOneStar',
        lang: 'en',
        size: '1x2',
        payload: {
          place: { name: 'Harbourside Inn', category: 'Hotel', locality: 'Old Harbour' },
          reviewer,
          rating: 1,
          text: 'We booked a sea-view room six weeks ahead and were given a room over the kitchen extractor instead, with a window onto the car park. The front desk shrugged and said the booking site had made a mistake. The bed sagged in the middle, the shower ran cold after two minutes, and the "quiet hours" were not observed by the bar downstairs until well after one.\n\nBreakfast was the only bright spot: fresh bread and good coffee. The location is perfect for the ferry, but I would stay anywhere else on the harbour before coming back here. Bring earplugs if you have no choice.',
          aspects: [
            { label: 'Rooms', rating: 1 },
            { label: 'Service', rating: 1 },
            { label: 'Location', rating: 4 },
          ],
          photos: [],
          likes: 1280,
        },
      },
    },
    {
      status: 'PENDING',
      locales: ['tr', 'en'],
      entry: {
        source: 'google-maps',
        id: 'google-maps:fx-edge-stars-only',
        occurredAt: '2025-12-30T17:45:00Z',
        href: 'https://maps.app.goo.gl/fxEdgeStarsOnly',
        lang: 'tr',
        size: '1x1',
        payload: {
          place: { name: 'Sahil Büfe', category: 'Büfe', locality: 'Liman' },
          reviewer,
          rating: 4,
          text: '',
          aspects: [],
          photos: [],
          likes: 0,
        },
      },
    },
    {
      status: 'PENDING',
      locales: ['tr', 'en'],
      entry: {
        source: 'google-maps',
        id: 'google-maps:fx-edge-five-aspects',
        occurredAt: '2026-06-21T20:15:00Z',
        href: 'https://maps.app.goo.gl/fxEdgeFiveAspects',
        lang: 'tr',
        size: '2x1',
        payload: {
          place: { name: 'Karaağaç Balık Evi', category: 'Balık restoranı', locality: 'Kıyı Köyü' },
          reviewer,
          rating: 5,
          text: 'Günün balığı ızgarada, yanında roka ve közlenmiş biber. Masalar suyun hemen kenarında; gün batımına doğru gelin.',
          aspects: [
            { label: 'Yemek', rating: 5 },
            { label: 'Hizmet', rating: 4 },
            { label: 'Atmosfer', rating: 5 },
            { label: 'Manzara', rating: 5 },
            { label: 'Fiyat', rating: 3 },
          ],
          photos: [
            scene('maps-fish-1', { shape: 'landscape', mood: 'dusk', water: true, locale: 'tr' }),
          ],
          likes: 7,
        },
      },
    },
    {
      status: 'PENDING',
      locales: ['tr', 'en'],
      entry: {
        source: 'google-maps',
        id: 'google-maps:fx-edge-three-photos',
        occurredAt: '2026-05-03T08:05:00Z',
        href: 'https://maps.app.goo.gl/fxEdgeThreePhotos',
        lang: 'en',
        size: '2x1',
        payload: {
          place: { name: 'Lakeside Trailhead Café', category: 'Café', locality: 'North Shore' },
          reviewer,
          rating: 5,
          text: 'The last coffee before the climb and the first cold drink after it. They fill water bottles for free and keep a shelf of trail maps by the door.',
          aspects: [
            { label: 'Food', rating: 4 },
            { label: 'Service', rating: 5 },
            { label: 'Atmosphere', rating: 5 },
          ],
          photos: [
            scene('maps-trailhead-1', {
              shape: 'landscape',
              mood: 'day',
              water: true,
              locale: 'en',
            }),
            scene('maps-trailhead-2', { shape: 'portrait', mood: 'mist', locale: 'en' }),
            scene('maps-trailhead-3', { shape: 'square', mood: 'autumn', locale: 'en' }),
          ],
          likes: 0,
        },
      },
    },
    {
      status: 'PENDING',
      locales: ['tr', 'en'],
      entry: {
        source: 'google-maps',
        id: 'google-maps:fx-edge-new-reviewer',
        occurredAt: '2024-04-18T11:00:00Z',
        href: 'https://maps.app.goo.gl/fxEdgeNewReviewer',
        lang: 'en',
        size: '1x2',
        payload: {
          place: {
            name: 'Pine Ridge Campground',
            category: 'Campground',
            locality: 'Upper Valley',
          },
          reviewer: { name: reviewer.name, avatar: null, localGuide: false, reviewCount: null },
          rating: 3,
          text: 'Flat pitches and clean toilets, but the showers are coin-operated and the shop closes at five.',
          aspects: [],
          photos: [],
          likes: 2,
        },
      },
    },
    {
      status: 'PENDING',
      locales: ['tr', 'en'],
      entry: {
        source: 'google-maps',
        id: 'google-maps:fx-edge-long-name',
        occurredAt: '2025-07-11T06:40:00Z',
        href: 'https://maps.app.goo.gl/fxEdgeLongName',
        lang: 'tr',
        size: '1x1',
        payload: {
          place: {
            name: 'Yukarı Kavrak Köyü Kültür ve Doğa Yürüyüşü Başlangıç Noktası ve Seyir Terası',
            category: null,
            locality: 'Kavrak Yaylası',
          },
          reviewer,
          rating: 4,
          text: 'Patikanın başında su, gölge ve bir harita panosu var. Sabah erken gelin; öğleden sonra otopark doluyor.',
          aspects: [],
          photos: [],
          likes: 5,
        },
      },
    },
  ]
}
