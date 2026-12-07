import { scene } from '../scene'
import type { FixturePeople, FixtureTrailItem } from './types'

/*
 * YouTube Shorts of the fixture trail. APPROVED items are on the public trails (and counted by the
 * e2e tests); add edge cases as PENDING: the card gallery shows them, the trails never do.
 */

export function youtubeItems({ youtube: channel }: FixturePeople): FixtureTrailItem[] {
  return [
    // ---- Turkish trail
    {
      status: 'APPROVED',
      locales: ['tr'],
      entry: {
        source: 'youtube',
        id: 'youtube:Fx7kQ2mPa1c',
        occurredAt: '2026-10-30T16:05:00Z',
        href: 'https://www.youtube.com/shorts/Fx7kQ2mPa1c',
        lang: 'tr',
        size: '2x2',
        payload: {
          videoId: 'Fx7kQ2mPa1c',
          title: 'Bulut denizinin üstünde 30 saniye #yürüyüş',
          channel,
          poster: scene('yt-sea-of-clouds', { shape: 'tall', mood: 'mist', locale: 'tr' }),
          durationSeconds: 31,
          stats: { views: 1240, likes: 96, comments: 0 },
        },
      },
    },
    {
      status: 'APPROVED',
      locales: ['tr'],
      entry: {
        source: 'youtube',
        id: 'youtube:Hb3nR8sLw0e',
        occurredAt: '2025-12-14T09:30:00Z',
        href: 'https://www.youtube.com/shorts/Hb3nR8sLw0e',
        lang: 'tr',
        size: '1x2',
        payload: {
          videoId: 'Hb3nR8sLw0e',
          title: 'Odun sobasında çay demlerken 45 saniye',
          channel,
          poster: scene('yt-tea', { shape: 'tall', mood: 'dawn', locale: 'tr' }),
          durationSeconds: 45,
          stats: { views: 3800, likes: 210, comments: 14 },
        },
      },
    },

    // ---- English trail
    {
      status: 'APPROVED',
      locales: ['en'],
      entry: {
        source: 'youtube',
        id: 'youtube:Kd9tV4yUq6g',
        occurredAt: '2026-10-30T16:10:00Z',
        href: 'https://www.youtube.com/shorts/Kd9tV4yUq6g',
        lang: 'en',
        size: '2x2',
        payload: {
          videoId: 'Kd9tV4yUq6g',
          title: '30 seconds above a sea of clouds #hiking',
          channel,
          poster: scene('yt-sea-of-clouds-en', { shape: 'tall', mood: 'mist' }),
          durationSeconds: 30,
          stats: { views: 860, likes: 71, comments: 6 },
        },
      },
    },

    // ---- Never public
    {
      status: 'HIDDEN',
      locales: ['tr', 'en'],
      entry: {
        source: 'youtube',
        id: 'youtube:Zq1hiddenAa',
        occurredAt: '2026-06-10T12:00:00Z',
        href: 'https://www.youtube.com/shorts/Zq1hiddenAa',
        lang: 'en',
        size: '2x2',
        payload: {
          videoId: 'Zq1hiddenAa',
          title: 'Hidden Short: must never reach a trail',
          channel,
          poster: scene('yt-hidden', { shape: 'tall', mood: 'night' }),
          durationSeconds: 12,
          stats: { views: 0, likes: 0, comments: 0 },
        },
      },
    },
  ]
}
