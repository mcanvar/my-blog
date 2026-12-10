import type { MediaCopies } from '../../../trail/copies'
import type {
  BlueskyPayload,
  StoredBlueskyPayload,
  StoredEntry,
  TrailAuthor,
  TrailImage,
} from '../../../trail/entry'
import { blueskyMediaKey, postUrl, profileUrl } from '../../../trail/sources/bluesky/urls'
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
  lang: 'tr' | 'en' | null,
  payload: Partial<StoredBlueskyPayload> & Pick<BlueskyPayload, 'text' | 'stats'>,
  size: StoredEntry['size'] = '1x1'
): StoredEntry {
  return {
    source: 'bluesky',
    id: `bluesky:${rkey}`,
    occurredAt,
    href: `${author.url}/post/${rkey}`,
    ...(lang ? { lang } : {}),
    size,
    payload: {
      author,
      facets: [],
      images: [],
      external: null,
      quote: null,
      video: null,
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
  const trRide = 'Akşam serinliğinde kısa bir tur: sahil yolu, rüzgâr ve martılar. #yolda'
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
      // A video, on the trail with its still frame copied to the site.
      status: 'APPROVED',
      locales: ['tr'],
      entry: post(
        me,
        '3m4tvideoride',
        '2026-10-21T16:40:00Z',
        'tr',
        {
          text: trRide,
          facets: facets(trRide, [['#yolda', 'tag']]),
          video: {
            still: {
              src: stillAt('evening-ride'),
              alt: 'Gün batımında sahil yolu, scooterın gidonunun üstünden',
              width: 1080,
              height: 1920,
            },
          },
          stats: { replies: 1, reposts: 0, likes: 12 },
        },
        '1x2'
      ),
      copies: copiesOf([
        [
          stillAt('evening-ride'),
          scene('evening-ride', { shape: 'tall', mood: 'dusk', locale: 'tr' }),
        ],
      ]),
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
    ...edgeCases(me),
    ...realShapes(me),
  ]
}

/** Card edge cases for the gallery: PENDING, so no trail shows them. */
function edgeCases(me: TrailAuthor): FixtureTrailItem[] {
  const deniz: TrailAuthor = {
    name: 'Deniz Aydın · Karadeniz Yürüyüşçüleri Derneği',
    handle: 'deniz-aydin-karadeniz-yuruyusculeri.bsky.social',
    url: 'https://bsky.app/profile/deniz-aydin-karadeniz-yuruyusculeri.bsky.social',
    avatar: null,
  }
  const trLong =
    'Uzun bir not: Muvaffakiyetsizleştiricileştiriveremeyebileceklerimizdenmişsinizcesine diye bir kelime var ve kartın içinde taşmadan kırılmalı. Bağlantılar da öyle: mcanvar.dev/paristen-virginiaya-dynamodb-tasima-gunlugu?utm_source=bluesky ayrıca @deniz.example ve #uzunmetin. Bitti.'
  const trEmoji =
    'Zirvede 🏔️ kahvaltı, inişte 👨‍👩‍👧 bir aile ve 🫖 bol çay. Selam @deniz.example! #kaçkar #yürüyüş'
  const trTwo =
    'Ayder’den Avusor’a: sis aşağıda kaldı, yayla yukarıda. Kaçkarlar’ın en kolay ama en uzun görünen patikası. #kaçkar'
  const trFour = 'Dört fotoğrafta bir hafta sonu: göl, sırt, sis ve dönüş yolu. 1/'
  const enLong =
    'A longer note to test the clamp: posts on Bluesky run to three hundred characters, and on a small card that is more than fits. Links stay readable too: mcanvar.dev/en/paris-to-virginia-dynamodb-migration-log#step-4 and a mention like @deniz.example or a tag like #longread wraps as well. The end.'
  const enFour = 'Four frames from one ridge walk, quoting the post that started it. #hiking'

  return [
    {
      status: 'PENDING',
      locales: ['tr'],
      entry: post(me, '3m6tlongtext2', '2026-10-28T09:00:00Z', 'tr', {
        text: trLong,
        facets: facets(trLong, [
          ['mcanvar.dev/paristen-virginiaya-dynamodb-tasima-gunlugu?utm_source=bluesky', 'link'],
          ['@deniz.example', 'mention'],
          ['#uzunmetin', 'tag'],
        ]),
        stats: { replies: 7, reposts: 18, likes: 240 },
      }),
    },
    {
      status: 'PENDING',
      locales: ['tr'],
      entry: post(me, '3m6temojifct2', '2026-09-30T15:20:00Z', 'tr', {
        text: trEmoji,
        facets: facets(trEmoji, [
          ['@deniz.example', 'mention'],
          ['#kaçkar', 'tag'],
          ['#yürüyüş', 'tag'],
        ]),
        stats: { replies: 1, reposts: 0, likes: 9 },
      }),
    },
    {
      status: 'PENDING',
      locales: ['tr'],
      entry: post(
        me,
        '3m6ttwoimage2',
        '2026-08-16T11:10:00Z',
        'tr',
        {
          text: trTwo,
          facets: facets(trTwo, [['#kaçkar', 'tag']]),
          images: [
            scene('two-1', { shape: 'portrait', mood: 'mist', locale: 'tr' }),
            scene('two-2', { shape: 'landscape', mood: 'day', water: true, locale: 'tr' }),
          ],
          stats: { replies: 3, reposts: 4, likes: 75 },
        },
        '2x1'
      ),
    },
    {
      status: 'PENDING',
      locales: ['tr'],
      entry: post(
        me,
        '3m6tfourimag2',
        '2026-06-21T18:00:00Z',
        'tr',
        {
          text: trFour,
          images: [
            scene('four-1', { shape: 'landscape', mood: 'day', water: true, locale: 'tr' }),
            scene('four-2', { shape: 'square', mood: 'autumn', locale: 'tr' }),
            scene('four-3', { shape: 'portrait', mood: 'mist', locale: 'tr' }),
            { ...scene('four-4', { shape: 'landscape', mood: 'dusk', locale: 'tr' }), alt: '' },
          ],
          threadMore: 2,
          stats: { replies: 12, reposts: 9, likes: 133 },
        },
        '2x2'
      ),
    },
    {
      status: 'PENDING',
      locales: ['tr'],
      entry: post(
        me,
        '3m6tnotext002',
        '2026-05-09T06:45:00Z',
        'tr',
        {
          text: '',
          images: [scene('no-text', { shape: 'wide', mood: 'dawn', locale: 'tr' })],
          stats: { replies: 0, reposts: 1, likes: 22 },
        },
        '2x1'
      ),
    },
    {
      status: 'PENDING',
      locales: ['tr'],
      entry: post(
        me,
        '3m6tnothumb02',
        '2026-04-14T08:30:00Z',
        'tr',
        {
          text: 'Eski ama hâlâ geçerli bir yazı: tabloları taşımadan önce yedek alın.',
          external: {
            url: 'https://mcanvar.dev/paristen-virginiaya-dynamodb-tasima-gunlugu',
            domain: 'mcanvar.dev',
            title: "Paris'ten Virginia'ya: bir DynamoDB taşıma günlüğü",
            description:
              'Silinen bir Amplify uygulamasının geride bıraktığı DynamoDB tablolarını eu-west-3’ten us-east-1’e adım adım taşımak.',
            thumb: null,
          },
          stats: { replies: 2, reposts: 6, likes: 48 },
        },
        '1x2'
      ),
    },
    {
      status: 'PENDING',
      locales: ['tr'],
      entry: post(me, '3m6tlongquot2', '2025-03-02T20:00:00Z', 'tr', {
        text: 'Uzun bir alıntı, uzun bir isim.',
        quote: {
          author: deniz,
          text: 'Her gün bir paragraf yazın. Yılın sonunda elinizde bir kitap olur. Kitap olmasa bile bir yıl boyunca ne düşündüğünüzü, nereye yürüdüğünüzü ve neyi merak ettiğinizi gösteren bir iz olur.',
          url: 'https://bsky.app/profile/deniz-aydin-karadeniz-yuruyusculeri.bsky.social/post/3kq2or6vfak2c',
          occurredAt: '2024-01-15T09:00:00Z',
        },
        threadMore: 1,
        stats: { replies: 0, reposts: 2, likes: 30 },
      }),
    },
    {
      status: 'PENDING',
      locales: ['en'],
      entry: post(
        me,
        '3m6elongtext2',
        '2026-10-30T09:00:00Z',
        'en',
        {
          text: enLong,
          facets: facets(enLong, [
            ['mcanvar.dev/en/paris-to-virginia-dynamodb-migration-log#step-4', 'link'],
            ['@deniz.example', 'mention'],
            ['#longread', 'tag'],
          ]),
          stats: { replies: 4, reposts: 11, likes: 96 },
        },
        '2x1'
      ),
    },
    {
      status: 'PENDING',
      locales: ['en'],
      entry: post(
        me,
        '3m6efourquot2',
        '2026-07-04T17:00:00Z',
        'en',
        {
          text: enFour,
          facets: facets(enFour, [['#hiking', 'tag']]),
          images: [
            scene('quote-1', { shape: 'portrait', mood: 'dawn' }),
            scene('quote-2', { shape: 'landscape', mood: 'mist', fog: true }),
            scene('quote-3', { shape: 'square', mood: 'day', water: true }),
            scene('quote-4', { shape: 'landscape', mood: 'dusk' }),
          ],
          quote: {
            author: me,
            text: 'Tomorrow: the long ridge, if the fog lets us.',
            url: 'https://bsky.app/profile/bs.mcanvar.dev/post/3m6eridgeplan',
            occurredAt: '2026-07-03T19:30:00Z',
          },
          stats: { replies: 6, reposts: 14, likes: 210 },
        },
        '1x2'
      ),
    },
    {
      status: 'PENDING',
      locales: ['en'],
      entry: post(
        { ...me, avatar: null },
        '3m6enoavatar2',
        '2026-03-12T12:00:00Z',
        'en',
        {
          text: 'Still true two years later.',
          quote: {
            author: me,
            text: 'The best documentation is a commit history you are not ashamed of.',
            url: 'https://bsky.app/profile/bs.mcanvar.dev/post/3k4docs2023x',
            occurredAt: '2023-09-03T10:00:00Z',
          },
          threadMore: 3,
          stats: { replies: 2, reposts: 7, likes: 61 },
        },
        '1x2'
      ),
    },
    {
      status: 'PENDING',
      locales: ['en'],
      entry: post(
        me,
        '3m6ezerostat2',
        '2026-02-02T07:30:00Z',
        'en',
        {
          text: 'Nobody has seen this one yet: no replies, no reposts, no likes.',
          stats: { replies: 0, reposts: 0, likes: 0 },
        },
        '2x1'
      ),
    },
    {
      status: 'PENDING',
      locales: ['en'],
      entry: post(
        me,
        '3m6ebigcount2',
        '2025-12-20T10:00:00Z',
        'en',
        {
          text: 'A post that travelled further than planned.',
          external: {
            url: 'https://mcanvar.dev/en/paris-to-virginia-dynamodb-migration-log',
            domain: 'mcanvar.dev',
            title: 'From Paris to Virginia: a DynamoDB migration log',
            description:
              'Moving the DynamoDB tables left behind by a deleted Amplify app from eu-west-3 to us-east-1, step by step.',
            thumb: scene('big-count', { shape: 'wide', mood: 'night' }),
          },
          stats: { replies: 1_204, reposts: 15_300, likes: 1_250_000 },
        },
        '1x2'
      ),
    },
    {
      status: 'PENDING',
      locales: ['en'],
      entry: post(
        me,
        '3m6etwonotxt2',
        '2025-09-05T13:00:00Z',
        'en',
        {
          text: '',
          images: [
            scene('pair-1', { shape: 'square', mood: 'autumn' }),
            { ...scene('pair-2', { shape: 'portrait', mood: 'day', water: true }), alt: '' },
          ],
          threadMore: 1,
          stats: { replies: 0, reposts: 0, likes: 4 },
        },
        '2x2'
      ),
    },
  ]
}

/*
 * Items in the shapes the adapter writes for real posts: the account by its DID, and images not
 * copied to the site yet, at Bluesky's own addresses. The DID and the blobs are invented, so the
 * addresses point at nothing; the admin previews them from there, the trails never show them.
 */

/** The fixture trail's Bluesky account. */
export const FIXTURE_BLUESKY_DID = 'did:plc:fixturetrailbskyaccount2'
const DID = FIXTURE_BLUESKY_DID
const OTHER_DID = 'did:plc:fixturequotedauthorbsky7'
const BASE32 = 'abcdefghijklmnopqrstuvwxyz234567'

/** A made-up blob CID, the same for the same name. */
function blob(name: string): string {
  let hash = 2166136261
  let cid = 'bafkrei'
  for (let i = 0; cid.length < 59; i++) {
    hash = Math.imul(hash ^ name.charCodeAt(i % name.length) ^ i, 16777619) >>> 0
    cid += BASE32[hash % 32]
  }
  return cid
}

const GONE = 'deleted-on-bluesky'
/** Blobs Bluesky no longer has: the fixtures' stand-in for its CDN answers 404 for them. */
export const FIXTURE_GONE_BLOBS: ReadonlySet<string> = new Set([blob(GONE)])

const cdn = (preset: string, did: string, name: string) =>
  `https://cdn.bsky.app/img/${preset}/plain/${did}/${blob(name)}`
const avatarAt = (did: string, name: string) => cdn('avatar', did, name)
const imageAt = (name: string) => cdn('feed_fullsize', DID, name)
const thumbAt = (name: string) => cdn('feed_thumbnail', DID, name)
const stillAt = (name: string) =>
  `https://video.bsky.app/watch/${encodeURIComponent(DID)}/${blob(name)}/thumbnail.jpg`

/** The copies of `urls` as a later step would record them, drawn by the scene generator. */
function copiesOf(urls: [string, TrailImage][]): MediaCopies {
  return Object.fromEntries(
    urls.map(([url, { src, width, height }]) => [blueskyMediaKey(url)!, { src, width, height }])
  )
}

function realShapes(site: TrailAuthor): FixtureTrailItem[] {
  const me: TrailAuthor = {
    name: site.name,
    handle: site.handle,
    url: profileUrl(DID),
    avatar: avatarAt(DID, 'me'),
  }
  const real = (...args: Parameters<typeof post>) => {
    const entry = post(...args)
    return { ...entry, href: postUrl(DID, entry.id.slice('bluesky:'.length)) }
  }
  const trVideo =
    'Fethiye sahil yolunda scooterla kısa bir tur. Rüzgâr arkadan, deniz solda. #yolda'
  const trLink = 'Yazıcı için yeni bir model buldum: makerworld.com/tr/models/1234'
  const copied = {
    avatar: avatarAt(DID, 'me'),
    first: imageAt('kackar-1'),
    second: imageAt('kackar-2'),
  }
  const copies = copiesOf([
    [copied.avatar, scene('copied-avatar', { shape: 'square', mood: 'dawn', locale: 'tr' })],
    [copied.first, scene('copied-1', { shape: 'landscape', mood: 'mist', locale: 'tr' })],
    [copied.second, scene('copied-2', { shape: 'portrait', mood: 'day', locale: 'tr' })],
  ])

  return [
    {
      status: 'PENDING',
      locales: ['tr'],
      entry: real(
        me,
        '3m7tvideotxt2',
        '2026-11-20T16:40:00Z',
        'tr',
        {
          text: trVideo,
          facets: facets(trVideo, [['#yolda', 'tag']]),
          video: {
            still: {
              src: stillAt('ride'),
              alt: 'Deniz kıyısındaki yolda, scooter sürenin omzunun üstünden çekilmiş görüntü',
              width: 1080,
              height: 1920,
            },
          },
          stats: { replies: 2, reposts: 0, likes: 3 },
        },
        '1x2'
      ),
    },
    {
      status: 'PENDING',
      locales: ['en'],
      entry: real(
        me,
        '3m7evideonot2',
        '2026-11-18T08:05:00Z',
        'en',
        {
          text: '',
          video: { still: { src: stillAt('harbour'), alt: '', width: 1920, height: 1080 } },
          stats: { replies: 0, reposts: 0, likes: 1 },
        },
        '2x1'
      ),
    },
    {
      // Every image already copied to the site: it can be approved as it is.
      status: 'PENDING',
      locales: ['tr'],
      entry: real(
        me,
        '3m7tcopied002',
        '2026-11-12T07:30:00Z',
        'tr',
        {
          text: 'Kaçkarlar’dan iki kare: biri sisin altında, biri üstünde.',
          images: [
            { src: copied.first, alt: 'Sisin içinden yükselen sırtlar', width: 4000, height: 2500 },
            {
              src: copied.second,
              alt: 'Bulutların üstünde bir yayla evi',
              width: 3000,
              height: 4500,
            },
          ],
          stats: { replies: 1, reposts: 0, likes: 4 },
        },
        '1x2'
      ),
      copies,
    },
    {
      status: 'PENDING',
      locales: ['en'],
      entry: real(
        me,
        '3m7eremoteim2',
        '2026-11-09T06:50:00Z',
        'en',
        {
          text: 'Morning light on the ridge, straight from the phone.',
          images: [
            {
              src: imageAt('ridge-light'),
              alt: 'Low sun on a grassy ridge, long shadows of two hikers',
              width: 4000,
              height: 3000,
            },
          ],
          stats: { replies: 0, reposts: 1, likes: 5 },
        },
        '1x2'
      ),
    },
    {
      // Bluesky no longer has its second image: approving it copies the rest and says which failed.
      status: 'PENDING',
      locales: ['en'],
      entry: real(
        me,
        '3m7egoneimg02',
        '2026-11-08T17:35:00Z',
        'en',
        {
          text: 'Two from the coast road. I took the second one down later.',
          images: [
            {
              src: imageAt('coast-road'),
              alt: 'A coast road bending around a headland in low sun',
              width: 4000,
              height: 3000,
            },
            { src: imageAt(GONE), alt: '', width: 3000, height: 4000 },
          ],
          stats: { replies: 0, reposts: 0, likes: 2 },
        },
        '1x2'
      ),
    },
    {
      status: 'PENDING',
      locales: ['en'],
      entry: real(me, '3m7equotenot2', '2026-11-06T21:15:00Z', 'en', {
        text: 'This one needs no words.',
        quote: {
          // Bluesky gave no display name: the handle stands in.
          author: {
            name: 'quietfields.bsky.social',
            handle: 'quietfields.bsky.social',
            url: profileUrl(OTHER_DID),
            avatar: avatarAt(OTHER_DID, 'quietfields'),
          },
          text: '',
          url: postUrl(OTHER_DID, '3m7equietpst2'),
          occurredAt: '2026-11-06T18:02:00.000Z',
        },
        stats: { replies: 0, reposts: 0, likes: 2 },
      }),
    },
    {
      status: 'PENDING',
      locales: ['tr'],
      entry: real(
        me,
        '3m7tquotelnk2',
        '2026-11-03T12:20:00Z',
        'tr',
        {
          text: 'Bu haberi okuyunca geçen yılki notumu hatırladım.',
          external: {
            url: 'https://example.com/haber/yayla-yolu-yeniden-acildi',
            domain: 'example.com',
            title: 'Yayla yolu yeniden açıldı',
            description: 'Kışın kapanan yol, bahar aylarında yeniden ulaşıma açıldı.',
            thumb: { src: thumbAt('yayla-yolu'), alt: '' },
          },
          quote: {
            author: me,
            text: 'Yayla yolu kapanmadan son bir tur.',
            url: postUrl(DID, '3l2tlastride2'),
            occurredAt: '2025-10-02T08:00:00.000Z',
          },
          stats: { replies: 0, reposts: 0, likes: 1 },
        },
        '2x1'
      ),
    },
    {
      status: 'PENDING',
      locales: ['tr'],
      entry: real(
        me,
        '3m7tbarelink2',
        '2026-10-24T10:00:00Z',
        'tr',
        {
          text: trLink,
          facets: facets(trLink, [['makerworld.com/tr/models/1234', 'link']]),
          external: {
            url: 'https://makerworld.com/tr/models/1234',
            domain: 'makerworld.com',
            title: '',
            description: '',
            thumb: null,
          },
          stats: { replies: 0, reposts: 0, likes: 0 },
        },
        '2x1'
      ),
    },
    {
      // Posts imported into Bluesky may name no language: they go to the default trail.
      status: 'PENDING',
      locales: ['tr'],
      entry: real(me, '3lvtnolang002', '2025-06-11T19:24:00.000Z', null, {
        text: 'Akşam yürüyüşü: sahil boyunca dört kilometre, dönüşte simit.',
        stats: { replies: 0, reposts: 0, likes: 0 },
      }),
    },
  ]
}
