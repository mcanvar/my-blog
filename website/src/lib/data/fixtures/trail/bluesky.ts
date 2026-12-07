import type { BlueskyPayload, ExternalEntry, TrailAuthor } from '../../../trail/entry'
import { scene } from '../scene'
import type { FixturePeople, FixtureTrailItem } from './types'

/*
 * Bluesky items of the fixture trail. APPROVED items are on the public trails (and counted by the
 * e2e tests); add edge cases as PENDING: the card gallery shows them, the trails never do.
 */

type FacetKind = BlueskyPayload['facets'][number]['kind']

/** Facet ranges found in `text`, in order. */
export function facets(text: string, marks: [string, FacetKind][]): BlueskyPayload['facets'] {
  let from = 0
  return marks.map(([part, kind]) => {
    const start = text.indexOf(part, from)
    if (start < 0) throw new Error(`Facet "${part}" is not in the text`)
    from = start + part.length
    return { start, end: from, kind }
  })
}

function post(
  author: TrailAuthor,
  rkey: string,
  occurredAt: string,
  lang: 'tr' | 'en',
  payload: Partial<BlueskyPayload> & Pick<BlueskyPayload, 'text' | 'stats'>,
  size: ExternalEntry['size'] = '1x1'
): ExternalEntry {
  return {
    source: 'bluesky',
    id: `bluesky:${rkey}`,
    occurredAt,
    href: `${author.url}/post/${rkey}`,
    lang,
    size,
    payload: {
      author,
      facets: [],
      images: [],
      external: null,
      quote: null,
      threadMore: 0,
      ...payload,
    },
  }
}

export function blueskyItems({ bluesky: me }: FixturePeople): FixtureTrailItem[] {
  const trText =
    'Kasımın ilk ayazlı sabahı. Çay demlendi, kod derlendi, sis bir türlü kalkmadı. Bugün tek satır bile yazsam sayılır. #günlük'
  const trLink =
    'Yeni yazı: Bu blog neden yana kayıyor? Zaman soldan sağa akar, okuma yukarıdan aşağı; ana sayfa ikisini ayrı tutuyor. #webtasarım'
  const trThread =
    'Eski blogu taşırken öğrendiğim beş şey, kısa bir dizi halinde. 1/ Silinen bir uygulama, tablolarını yanında götürmüyor.'
  const trQuote =
    'Tam olarak bu. Az ama düzenli yazmak, çok ama arada bir yazmaktan iyidir. @deniz.example'
  const enText =
    'First frost of November. Tea brewed, code compiled, the fog never lifted. Even one line today counts. #journal'
  const enLink =
    'New post: what GEO means for a personal blog, and what I changed here. Answer first, cite sources, publish llms.txt. mcanvar.dev/en/writing-for-search-and-ai-engines'

  return [
    // ---- Turkish trail
    {
      status: 'APPROVED',
      locales: ['tr'],
      entry: post(me, '3m5bq2kfyxs2a', '2026-11-03T07:42:00Z', 'tr', {
        text: trText,
        facets: facets(trText, [['#günlük', 'tag']]),
        stats: { replies: 3, reposts: 1, likes: 42 },
      }),
    },
    {
      status: 'APPROVED',
      locales: ['tr'],
      entry: post(
        me,
        '3m4zr7wdlgk2c',
        '2026-10-13T06:30:00Z',
        'tr',
        {
          text: trLink,
          facets: facets(trLink, [['#webtasarım', 'tag']]),
          external: {
            url: 'https://mcanvar.dev/neden-yatay-bir-ana-sayfa',
            domain: 'mcanvar.dev',
            title: 'Neden yatay bir ana sayfa?',
            description:
              'Bir blog bir zaman çizelgesidir. Zaman soldan sağa akar, okuma yukarıdan aşağı. İkisini ayıran bir tasarım.',
            thumb: scene('link-horizontal', { shape: 'wide', mood: 'dawn', locale: 'tr' }),
          },
          stats: { replies: 9, reposts: 31, likes: 204 },
        },
        '2x1'
      ),
    },
    {
      status: 'APPROVED',
      locales: ['tr'],
      entry: post(
        me,
        '3m3xk5ptbwu2e',
        '2026-08-22T10:00:00Z',
        'tr',
        {
          text: 'Hafta sonu rotası: üç göl, iki geçit ve hiç beklenmeyen bir yağmur.',
          images: [
            scene('route-1', { shape: 'landscape', mood: 'day', water: true, locale: 'tr' }),
            scene('route-2', { shape: 'portrait', mood: 'mist', locale: 'tr' }),
            scene('route-3', { shape: 'square', mood: 'dusk', water: true, locale: 'tr' }),
          ],
          stats: { replies: 4, reposts: 2, likes: 58 },
        },
        '1x2'
      ),
    },
    {
      status: 'APPROVED',
      locales: ['tr'],
      entry: post(me, '3m2pd4hyzrn2k', '2026-07-30T12:45:00Z', 'tr', {
        text: trQuote,
        facets: facets(trQuote, [['@deniz.example', 'mention']]),
        quote: {
          author: {
            name: 'Deniz Aydın',
            handle: 'deniz.example',
            url: 'https://bsky.app/profile/deniz.example',
            avatar: null,
          },
          text: 'Her gün bir paragraf yazın. Yılın sonunda elinizde bir kitap olur.',
          url: 'https://bsky.app/profile/deniz.example/post/3m2or6vfakd2c',
          occurredAt: '2026-07-29T20:10:00Z',
        },
        stats: { replies: 0, reposts: 5, likes: 61 },
      }),
    },
    {
      status: 'APPROVED',
      locales: ['tr'],
      entry: post(me, '3lzvq2mxcae2b', '2025-11-22T08:15:00Z', 'tr', {
        text: trThread,
        threadMore: 4,
        stats: { replies: 14, reposts: 22, likes: 318 },
      }),
    },
    {
      status: 'APPROVED',
      locales: ['tr'],
      entry: post(
        me,
        '3lwub3nqsxt2f',
        '2025-07-12T17:30:00Z',
        'tr',
        {
          text: 'Haftanın ofisi: tek bir ahşap masa, ikinci ekran yok, çay el altında.',
          images: [scene('office-week', { shape: 'landscape', mood: 'autumn', locale: 'tr' })],
          stats: { replies: 2, reposts: 0, likes: 27 },
        },
        '1x2'
      ),
    },
    {
      status: 'APPROVED',
      locales: ['tr'],
      entry: post(me, '3ldcm6rjwio2s', '2024-12-02T19:00:00Z', 'tr', {
        text: 'Yıl biterken küçük bir not: bu yıl tek yazı yayımlamadım ama her hafta yürüdüm. Belki ikisi aynı şeydir.',
        stats: { replies: 0, reposts: 0, likes: 15 },
      }),
    },

    // ---- English trail
    {
      status: 'APPROVED',
      locales: ['en'],
      entry: post(me, '3m5aw7nbtcp2d', '2026-11-02T08:00:00Z', 'en', {
        text: enText,
        facets: facets(enText, [['#journal', 'tag']]),
        stats: { replies: 2, reposts: 0, likes: 19 },
      }),
    },
    {
      status: 'APPROVED',
      locales: ['en'],
      entry: post(
        me,
        '3m3hq5vbxkd2a',
        '2026-09-15T07:00:00Z',
        'en',
        {
          text: enLink,
          facets: facets(enLink, [['mcanvar.dev/en/writing-for-search-and-ai-engines', 'link']]),
          external: {
            url: 'https://mcanvar.dev/en/writing-for-search-and-ai-engines',
            domain: 'mcanvar.dev',
            title: 'Writing for search and AI engines',
            description:
              'JSON-LD, llms.txt and an answer-first structure: what GEO means for a personal blog.',
            thumb: null,
          },
          stats: { replies: 5, reposts: 12, likes: 88 },
        },
        '2x1'
      ),
    },
    {
      status: 'APPROVED',
      locales: ['en'],
      entry: post(
        me,
        '3m26fz4tqol2h',
        '2025-10-20T16:00:00Z',
        'en',
        {
          text: 'Office for the week: one wooden table, no second monitor, tea within reach.',
          images: [scene('office-week-en', { shape: 'landscape', mood: 'autumn' })],
          stats: { replies: 6, reposts: 3, likes: 102 },
        },
        '1x2'
      ),
    },

    // ---- Never public
    {
      status: 'PENDING',
      locales: ['tr'],
      entry: post(me, '3m5cpendingx2', '2026-11-05T10:00:00Z', 'tr', {
        text: 'Onay bekleyen gönderi: patikada görünmemeli.',
        stats: { replies: 0, reposts: 0, likes: 0 },
      }),
    },
  ]
}
