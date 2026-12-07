import type { Locale } from '../../../types'
import type { TrailAuthor, YouTubeEntry } from '../../../trail/entry'
import { scene } from '../scene'
import type { FixturePeople, FixtureTrailItem } from './types'

/*
 * YouTube Shorts of the fixture trail. APPROVED items are on the public trails (and counted by the
 * e2e tests); add edge cases as PENDING: the card gallery shows them, the trails never do.
 */

type EdgeCase = 'long' | 'plain' | 'quiet' | 'noAvatar' | 'bright'

/**
 * A title of about 100 characters with several hashtags and large counts; one without hashtags;
 * zero views, likes and comments; a channel with no avatar and a long handle, seen once; and the
 * brightest poster the scenes can draw, under white text.
 */
function edgeCases(
  channel: TrailAuthor,
  locale: Locale,
  titles: Record<EdgeCase, string>
): FixtureTrailItem[] {
  const cases: Record<
    EdgeCase,
    Pick<YouTubeEntry, 'occurredAt' | 'size'> & Omit<YouTubeEntry['payload'], 'title' | 'videoId'>
  > = {
    long: {
      occurredAt: '2026-09-12T05:40:00Z',
      size: '2x2',
      channel,
      poster: scene(`yt-edge-long-${locale}`, { shape: 'tall', mood: 'dawn', fog: true, locale }),
      durationSeconds: 58,
      stats: { views: 1_250_000, likes: 48_200, comments: 1_340 },
    },
    plain: {
      occurredAt: '2026-08-02T06:15:00Z',
      size: '1x2',
      channel,
      poster: scene(`yt-edge-plain-${locale}`, { shape: 'tall', mood: 'day', locale }),
      durationSeconds: 45,
      stats: { views: 3_400, likes: 210, comments: 14 },
    },
    quiet: {
      occurredAt: '2026-07-21T03:55:00Z',
      size: '2x2',
      channel,
      poster: scene(`yt-edge-quiet-${locale}`, { shape: 'tall', mood: 'dusk', locale }),
      durationSeconds: 20,
      stats: { views: 0, likes: 0, comments: 0 },
    },
    noAvatar: {
      occurredAt: '2026-06-30T11:00:00Z',
      size: '1x2',
      channel: { ...channel, handle: '@mevlutcanvar.outdoors', avatar: null },
      poster: scene(`yt-edge-noavatar-${locale}`, { shape: 'tall', mood: 'autumn', locale }),
      durationSeconds: 39,
      stats: { views: 1, likes: 1, comments: 0 },
    },
    bright: {
      occurredAt: '2026-05-18T08:30:00Z',
      size: '2x2',
      channel,
      poster: scene('yt-bright-b', { shape: 'tall', mood: 'mist', water: true, fog: true, locale }),
      durationSeconds: 15,
      stats: { views: 86_000, likes: 3_100, comments: 92 },
    },
  }
  const codes: Record<EdgeCase, string> = {
    long: 'Lg',
    plain: 'Pl',
    quiet: 'Qt',
    noAvatar: 'Na',
    bright: 'Br',
  }

  return (Object.keys(cases) as EdgeCase[]).map((key) => {
    const { occurredAt, size, ...payload } = cases[key]
    const videoId = `edge${codes[key]}${locale}000`
    return {
      status: 'PENDING',
      locales: [locale],
      entry: {
        source: 'youtube',
        id: `youtube:${videoId}`,
        occurredAt,
        href: `https://www.youtube.com/shorts/${videoId}`,
        lang: locale,
        size,
        payload: { videoId, title: titles[key], ...payload },
      },
    }
  })
}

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

    // ---- Edge cases for the card gallery
    ...edgeCases(channel, 'tr', {
      long: 'Kaçkarlar’da sisin içinden geçip bulutların üstüne çıktığımız o sabah #yürüyüş #kaçkar #doğa #rize',
      plain: 'Yaylada sabah: kuşlar, inekler ve bir termos çay',
      quiet: 'Kimsenin izlemediği bir gün doğumu #şafak',
      noAvatar: 'Ayder’den Avusor’a giden patika, baştan sona',
      bright: 'Sisin en açık hali #sis',
    }),
    ...edgeCases(channel, 'en', {
      long: 'The morning we walked up through the fog and came out above the clouds #hiking #kackar #nature #rize',
      plain: 'Morning on the plateau: birds, cows and a flask of tea',
      quiet: 'A sunrise nobody watched #dawn',
      noAvatar: 'The trail from Ayder to Avusor, start to finish',
      bright: 'Fog at its brightest #fog',
    }),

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
