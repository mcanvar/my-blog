import { BLUESKY_API } from '../../trail/sources/bluesky/pull'
import {
  at,
  byteFacet,
  embed,
  feedItem,
  OTHER,
  postUri,
  profile,
  repost,
  type PostOptions,
} from '../../../test/bluesky'
import { FIXTURE_ACCOUNT } from './bluesky-account'

/*
 * An invented Bluesky account and its feed, served the way the public API serves them, so that
 * "Sync now" runs the real sync against it with fixtures (BLOG_DATA_SOURCE=fixtures): every text
 * and image is made up, the images point at nothing, and nothing leaves the machine.
 *
 * Four hundred feed items, newest first, thirty hours apart, from 5 December 2026 back to late
 * July 2025. The fixture source starts with its cut-off on 26 November 2026, which brings in five
 * posts; moving it back to 4 August 2025 brings in about three hundred over two runs.
 */

const { did: DID, handle: HANDLE, name: NAME } = FIXTURE_ACCOUNT
const NEWEST = Date.parse('2026-12-05T18:20:00.000Z')
const SPACING = 30 * 3_600_000
const SIZE = 400

const TR = [
  'Sabah yürüyüşünde sis vardı, dönüşte güneş açtı. #günlük',
  'Bugün eski bir projeyi açtım, ne kadar çok şey unutmuşum. #kod',
  'Çayı demledim, notlarımı topladım; yarın yazıya dönüşecek. #yazı',
  'Yağmurdan sonra sahil yolu bomboştu. #yolda',
  'Kitaplığı yeniden düzenledim, yarısını hiç okumamışım. #okuma',
  'Küçük bir hata yüzünden bütün öğleden sonra gitti. #kod',
  'Akşam ışığı balkona vurunca her şey biraz daha güzel. #günlük',
  'Yeni yazıcı modeli bitti, ilk baskı fena değil. #üretim',
]
const EN = [
  'Fog on the morning walk, sun on the way back. #journal',
  'Opened an old project today and forgot how much I had forgotten. #code',
  'A quiet evening, a long list, and one thing actually done. #journal',
  'Reading more than writing this week, and that is fine. #reading',
]

const BASE32 = '234567abcdefghijklmnopqrstuvwxyz'

/** A record key in Bluesky's own form: the time it was written, sortable. */
function tid(time: number, clock: number): string {
  let value = (BigInt(time) * 1000n) << 10n
  value |= BigInt(clock & 1023)
  let out = ''
  for (let i = 0; i < 13; i++) {
    out = BASE32[Number(value & 31n)] + out
    value >>= 5n
  }
  return out
}

const owner = {
  handle: HANDLE,
  displayName: NAME,
  avatar: at.avatar('fixture-owner', DID),
}

/** What the slot at each position of a cycle of twenty holds. */
const CYCLE = [
  'text',
  'images',
  'text',
  'thread',
  'thread',
  'root',
  'link',
  'text',
  'repost',
  'quote',
  'text',
  'video',
  'images',
  'reply',
  'text',
  'labelled',
  'link',
  'text',
  'images',
  'text',
] as const

function text(k: number): { text: string; langs: string[] | null } {
  if (k % 40 === 17) return { text: 'Akşam yürüyüşü, dönüşte simit.', langs: null }
  if (k % 4 === 3) return { text: EN[k % EN.length]!, langs: ['en'] }
  return { text: TR[k % TR.length]!, langs: ['tr'] }
}

function tags(value: string) {
  const tag = /#\S+/.exec(value)?.[0]
  return tag ? [byteFacet(value, tag, 'tag')] : undefined
}

function build(): Record<string, unknown>[] {
  const times = Array.from({ length: SIZE }, (_, k) => NEWEST - k * SPACING)
  const keys = times.map((time, k) => tid(time, k))
  const createdAt = (k: number) => new Date(times[k]!).toISOString()
  const post = (k: number, extra: Partial<PostOptions> = {}) => {
    const words = text(k)
    const body = extra.text ?? words.text
    return feedItem({
      did: DID,
      author: owner,
      createdAt: createdAt(k),
      langs: words.langs,
      counts: {
        likeCount: (k * 7) % 6,
        repostCount: k % 13 === 0 ? 1 : 0,
        replyCount: k % 5 === 0 ? 1 : 0,
      },
      ...extra,
      text: body,
      facets: tags(body),
      rkey: keys[k]!,
    })
  }

  return times.map((_, k) => {
    const cycle = Math.floor(k / CYCLE.length)
    // One post the card cannot show: it is reported, and the rest come in.
    if (k === 2) return post(k, { embed: { $type: 'app.bsky.embed.poll#view' } })
    switch (CYCLE[k % CYCLE.length]!) {
      case 'text':
        return post(k)
      case 'images': {
        const count = (cycle % 4) + 1
        return post(k, {
          embed: embed.images(
            ...Array.from({ length: count }, (_, i) => ({
              name: `fixture-${k}-${i}`,
              alt: i === 0 ? 'Sisli bir sırt, arkada alçak güneş' : '',
              ratio: (i % 2 === 0 ? [4000, 3000] : [3000, 4000]) as [number, number],
              did: DID,
            }))
          ),
        })
      }
      case 'thread': {
        // Two later posts of the thread whose first post comes after them in the feed.
        const root = k + (CYCLE[(k + 1) % CYCLE.length] === 'root' ? 1 : 2)
        const parent = root === k + 1 ? root : k + 1
        return post(k, {
          text: `${k % 2 ? '3/' : '2/'} Devamı: küçük adımlar, kısa notlar.`,
          reply: { parent: postUri(keys[parent]!, DID), root: postUri(keys[root]!, DID) },
        })
      }
      case 'root':
        return post(k, {
          text: '1/ Bir dizi not: bu hafta neler öğrendim.',
          // Every other thread is counted by the API, the rest from the posts that follow.
          ...(cycle % 2 === 0 ? { thread: { index: 1, count: 3 } } : {}),
        })
      case 'link':
        return post(k, {
          embed: embed.external({
            uri: `https://example.com/notlar/${k}`,
            title: cycle % 3 === 0 ? '' : 'Haftanın notları',
            description: cycle % 3 === 0 ? '' : 'Kısa bir derleme: okunanlar, yapılanlar.',
            ...(cycle % 2 === 0 ? { thumb: at.thumb(`fixture-link-${k}`, DID) } : {}),
          }),
        })
      case 'repost':
        return repost(`3mfxrepost${String(k).padStart(3, '0')}`, createdAt(k))
      case 'quote':
        return post(k, {
          embed: embed.record(
            embed.quoted(keys[k + 5] ?? keys[0]!, {
              did: DID,
              author: owner,
              text: 'Eski bir not, hâlâ geçerli.',
              createdAt: createdAt(Math.min(k + 5, SIZE - 1)),
            })
          ),
        })
      case 'video':
        return post(k, {
          ...(cycle % 3 === 1 ? { text: '' } : {}),
          embed: embed.video(`fixture-video-${k}`, {
            thumbnail: at.still(`fixture-video-${k}`, DID),
            aspectRatio: cycle % 2 ? { width: 1920, height: 1080 } : { width: 1080, height: 1920 },
            ...(cycle % 2 ? { alt: 'Sahil yolunda kısa bir tur' } : {}),
          }),
        })
      case 'reply':
        return post(k, {
          text: 'Katılıyorum, ben de aynısını yaşadım.',
          reply: {
            parent: postUri('3mfxotherpost2', OTHER),
            root: postUri('3mfxotherpost2', OTHER),
          },
        })
      case 'labelled':
        return post(k, { selfLabels: ['graphic-media'] })
    }
  })
}

let feed: Record<string, unknown>[] | null = null

/** The time the feed sorts an item by: a repost's, or its post's creation. */
function sortTime(item: Record<string, unknown>): number {
  const reason = item.reason as { indexedAt: string } | undefined
  const post = item.post as { record: { createdAt: string } }
  return Date.parse(reason?.indexedAt ?? post.record.createdAt)
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const notFound = () => json({ error: 'InvalidRequest', message: 'Profile not found' }, 400)

/** The public API, as far as the sync and the account lookup use it, for the invented account. */
export const fixtureBlueskyFetch: typeof fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  const actor = url.searchParams.get('actor')
  if (url.origin !== BLUESKY_API) return json({ error: 'NotFound' }, 404)
  if (url.pathname === '/xrpc/app.bsky.actor.getProfile') {
    if (actor !== HANDLE && actor !== DID) return notFound()
    return json(profile(DID, owner))
  }
  if (url.pathname === '/xrpc/app.bsky.feed.getAuthorFeed') {
    if (actor !== DID) return notFound()
    feed ??= build()
    const cursor = url.searchParams.get('cursor')
    const limit = Math.min(100, Number(url.searchParams.get('limit') ?? 50))
    const after = cursor ? feed.filter((item) => sortTime(item) < Date.parse(cursor)) : feed
    const page = after.slice(0, limit)
    const last = page.at(-1)
    return json({
      feed: page,
      ...(after.length > page.length && last
        ? { cursor: new Date(sortTime(last)).toISOString().replace('.000Z', 'Z') }
        : {}),
    })
  }
  return json({ error: 'MethodNotImplemented' }, 501)
}
