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
  ]
}
