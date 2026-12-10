import { describe, expect, it } from 'vitest'
import {
  at,
  byteFacet,
  embed,
  feedItem,
  OTHER,
  OWNER,
  postUri,
  repost,
  type PostOptions,
} from '../../../../test/bluesky'
import { incomingEntry } from '../adapter'
import { storedEntrySchema } from '../../schemas'
import { readFeedPage, type BlueskyConfig } from './feed'

const config: BlueskyConfig = { did: OWNER, cutoff: '2025-08-04T16:55:58.930Z', defaultLang: 'tr' }

function page(...feed: unknown[]) {
  const result = readFeedPage({ feed, cursor: '2025-07-27T16:13:23Z' }, config)
  if (!result) throw new Error('Not a page')
  return result
}
/** The single item a post becomes; fails when it is skipped or unreadable. */
function one(options: PostOptions) {
  const result = page(feedItem(options))
  expect(result.unreadable).toEqual([])
  expect(result.skipped).toEqual({})
  expect(result.items).toHaveLength(1)
  return result.items[0]!
}
const reason = (options: PostOptions) => page(feedItem(options)).unreadable[0]?.reason

describe('reading a page of the author feed', () => {
  it('shapes the owner’s post into an incoming item that passes the stored schema', () => {
    const text = 'Ancak #EceÜner olayı açıkça gösteriyor ki…'
    const item = one({
      rkey: '3n3r7fsg2h22m',
      text,
      facets: [byteFacet(text, '#EceÜner', 'tag')],
      createdAt: '2026-12-03T14:48:45.507+03:00',
      counts: { replyCount: 1, repostCount: 2, likeCount: 5, quoteCount: 3 },
    })
    expect(item).toEqual({
      externalId: '3n3r7fsg2h22m',
      occurredAt: '2026-12-03T11:48:45.507Z',
      url: `https://bsky.app/profile/${OWNER}/post/3n3r7fsg2h22m`,
      lang: 'tr',
      locales: ['tr'],
      size: '1x1',
      payload: {
        author: {
          name: 'Owner Person',
          handle: 'owner.example.com',
          url: `https://bsky.app/profile/${OWNER}`,
          avatar: at.avatar(`avatar-${OWNER}`),
        },
        text,
        facets: [{ start: 6, end: 14, kind: 'tag' }],
        images: [],
        external: null,
        quote: null,
        video: null,
        threadMore: 0,
        stats: { replies: 1, reposts: 2, likes: 5 },
      },
      // Without the API's count, the run counts the thread (see `pullBluesky`).
      incomplete: ['threadMore'],
    })
    expect(storedEntrySchema.safeParse(incomingEntry('bluesky', item)).success).toBe(true)
  })

  it('counts every feed item it leaves out, by reason', () => {
    const owner = (rkey: string) => postUri(rkey, OWNER)
    const result = page(
      repost('3mrepost00001'),
      { ...feedItem({ rkey: '3mpinned00001' }), reason: { $type: 'app.bsky.feed.defs#reasonPin' } },
      feedItem({ rkey: '3mother000001', did: OTHER }),
      feedItem({ rkey: '3mold00000001', createdAt: '2025-08-04T10:04:54.000Z' }),
      feedItem({
        rkey: '3mreply000001',
        reply: { parent: postUri('x', OTHER), root: postUri('y', OTHER) },
      }),
      // In the owner's own thread, but answering someone else.
      feedItem({ rkey: '3mreply000002', reply: { parent: postUri('x', OTHER), root: owner('a') } }),
      feedItem({ rkey: '3mthread00001', reply: { parent: owner('a'), root: owner('a') } }),
      feedItem({ rkey: '3mlabel000001', selfLabels: ['porn'] }),
      feedItem({ rkey: '3mlabel000002', labels: [{ src: OWNER, val: 'sexual' }] }),
      feedItem({
        rkey: '3mlabel000003',
        author: { labels: [{ src: OWNER, val: '!no-unauthenticated' }] },
      }),
      feedItem({ rkey: '3mkept0000001' })
    )
    expect(result.skipped).toEqual({
      repost: 2,
      'other-author': 1,
      'before-cutoff': 1,
      reply: 2,
      thread: 1,
      labelled: 3,
    })
    expect(result.items.map((i) => i.externalId)).toEqual(['3mkept0000001'])
    expect(result.unreadable).toEqual([])
  })

  it('keeps a post a labeller marked, and one created exactly at the cut-off', () => {
    const result = page(
      feedItem({ rkey: '3mlabelled001', labels: [{ src: OTHER, val: 'spam' }] }),
      feedItem({ rkey: '3mexactly0001', createdAt: config.cutoff! })
    )
    expect(result.items.map((i) => i.externalId)).toEqual(['3mlabelled001', '3mexactly0001'])
  })

  it('says when the page reaches the cut-off, by a post’s time or a repost’s', () => {
    expect(page(feedItem({ rkey: '3mnew00000001' })).reachedCutoff).toBe(false)
    expect(
      page(feedItem({ rkey: '3mold00000001', createdAt: '2025-01-01T00:00:00.000Z' })).reachedCutoff
    ).toBe(true)
    expect(page(repost('3mrepost00001', '2024-01-01T00:00:00.000Z')).reachedCutoff).toBe(true)
    const noCutoff = readFeedPage(
      { feed: [feedItem({ rkey: '3mold00000001', createdAt: '2018-05-09T06:47:29.000Z' })] },
      { ...config, cutoff: null }
    )!
    expect(noCutoff.reachedCutoff).toBe(false)
    expect(noCutoff.items).toHaveLength(1)
    expect(noCutoff.cursor).toBeNull()
  })

  it('reports a post it cannot read with its reason, and reads the rest of the page', () => {
    const broken = feedItem({ rkey: '3mbroken00001' })
    ;(broken.post as Record<string, unknown>).record = { text: 'no time' }
    const elsewhere = feedItem({ rkey: '3mwrongdid001' })
    ;(elsewhere.post as Record<string, unknown>).uri = postUri('3mwrongdid001', OTHER)
    const result = page(
      broken,
      { post: 'nothing' },
      null,
      feedItem({ rkey: '3mbadtime0001', createdAt: 'yesterday' }),
      elsewhere,
      feedItem({ rkey: '3mgood0000001' })
    )
    expect(result.items.map((i) => i.externalId)).toEqual(['3mgood0000001'])
    expect(result.unreadable).toEqual([
      {
        uri: postUri('3mbroken00001'),
        reason: expect.stringMatching(/^The feed item cannot be read at post\.record\.createdAt: /),
      },
      { uri: null, reason: expect.stringMatching(/^The feed item cannot be read at post: /) },
      { uri: null, reason: expect.stringMatching(/^The feed item cannot be read at \(root\): /) },
      { uri: postUri('3mbadtime0001'), reason: 'It has no creation time' },
      { uri: postUri('3mwrongdid001', OTHER), reason: 'Its address is not a post of this account' },
    ])
  })

  it('is no page when the answer is not one', () => {
    for (const answer of [undefined, null, 'feed', {}, { feed: 'x' }, { feed: [], cursor: 3 }])
      expect(readFeedPage(answer, config), JSON.stringify(answer)).toBeNull()
    expect(readFeedPage({ feed: [] }, config)).toEqual({
      items: [],
      continuations: [],
      skipped: {},
      unreadable: [],
      notes: {},
      cursor: null,
      reachedCutoff: false,
    })
  })
})

describe('the shape of each embed', () => {
  it('takes up to four images with their alt text and the size Bluesky gives', () => {
    const item = one({
      rkey: '3mimages00001',
      embed: embed.images(
        { name: 'a', alt: 'Sisin içinden yükselen sırtlar', ratio: [4000, 3000] },
        { name: 'b', ratio: null },
        { name: 'c' },
        { name: 'd' },
        { name: 'e' }
      ),
    })
    expect(item.payload.images).toEqual([
      { src: at.image('a'), alt: 'Sisin içinden yükselen sırtlar', width: 4000, height: 3000 },
      { src: at.image('b'), alt: '' },
      { src: at.image('c'), alt: '', width: 4000, height: 3000 },
      { src: at.image('d'), alt: '', width: 4000, height: 3000 },
    ])
    expect(item.size).toBe('1x2')
  })

  it('clips alt text to what the card keeps', () => {
    const alt = `${'ç'.repeat(999)}😀 and more`
    const item = one({ rkey: '3mlongalt0001', embed: embed.images({ name: 'a', alt }) })
    expect(item.payload.images[0]!.alt).toBe(`${'ç'.repeat(999)}…`)
  })

  it('takes a link card with a thumbnail, whose size is unknown', () => {
    const item = one({
      rkey: '3mlink0000001',
      embed: embed.external({
        uri: 'https://www.youtube.com/shorts/8ilh1-arFqI?si=x',
        title: 'Maaş tartışması sürüyor',
        description: 'YouTube video by Somebody',
        thumb: at.thumb('yt'),
      }),
    })
    expect(item.payload.external).toEqual({
      url: 'https://www.youtube.com/shorts/8ilh1-arFqI?si=x',
      domain: 'youtube.com',
      title: 'Maaş tartışması sürüyor',
      description: 'YouTube video by Somebody',
      thumb: { src: at.thumb('yt'), alt: '' },
    })
    expect(item.size).toBe('2x1')
  })

  it('takes a link card without a thumbnail, title or description', () => {
    const item = one({
      rkey: '3mbarelink001',
      embed: embed.external({ uri: 'https://makerworld.com/tr/models/1' }),
    })
    expect(item.payload.external).toEqual({
      url: 'https://makerworld.com/tr/models/1',
      domain: 'makerworld.com',
      title: '',
      description: '',
      thumb: null,
    })
  })

  it('takes a quoted post, its author’s handle standing in for an empty name', () => {
    const quoted = embed.quoted('3mqzhek4byc24', {
      text: 'Please may we never have another one.',
      createdAt: '2026-07-19T21:55:23.181+03:00',
      author: { displayName: '  ' },
    })
    const item = one({ rkey: '3mqzvqvhjck2p', text: 'This 👍', embed: embed.record(quoted) })
    expect(item.payload.quote).toEqual({
      author: {
        name: 'friend.example.org',
        handle: 'friend.example.org',
        url: `https://bsky.app/profile/${OTHER}`,
        avatar: at.avatar(`avatar-${OTHER}`, OTHER),
      },
      text: 'Please may we never have another one.',
      url: `https://bsky.app/profile/${OTHER}/post/3mqzhek4byc24`,
      occurredAt: '2026-07-19T18:55:23.181Z',
    })
  })

  it('takes a quoted post without text, and the owner quoting himself', () => {
    const item = one({
      rkey: '3m7quotegone2',
      embed: embed.record(embed.quoted('3mownpost0001', { did: OWNER, text: '' })),
    })
    expect(item.payload.quote).toMatchObject({ text: '', author: { handle: 'owner.example.com' } })
  })

  it('turns a quote that is gone, blocked, detached or not a post into no quote, and notes it', () => {
    for (const record of [
      embed.notFound('3mgone0000001'),
      embed.blocked('3mblocked0001'),
      embed.detached('3mdetached001'),
      embed.feed(),
      { ...embed.quoted('3mbadtime0001'), value: { $type: 'app.bsky.feed.post', createdAt: 'x' } },
      { ...embed.quoted('3mnotyours001'), uri: postUri('3mnotyours001', OWNER) },
    ]) {
      const result = page(feedItem({ rkey: '3mquoting0001', embed: embed.record(record) }))
      expect(result.items[0]?.payload.quote, JSON.stringify(record)).toBeNull()
      expect(result.notes).toEqual({ 'quote-unavailable': 1 })
    }
  })

  it('leaves out a quote whose author asks not to be shown to people signed out', () => {
    const quoted = embed.quoted('3mpo7rpyhbk2s', {
      author: { labels: [{ src: OTHER, val: '!no-unauthenticated' }] },
    })
    const result = page(feedItem({ rkey: '3mquoting0001', embed: embed.record(quoted) }))
    expect(result.items[0]?.payload.quote).toBeNull()
    expect(result.notes).toEqual({ 'quote-signed-in-only': 1 })
    // A label someone else put on that author is not the author's request.
    const other = embed.quoted('3mpo7rpyhbk2s', {
      author: { labels: [{ src: OWNER, val: '!no-unauthenticated' }] },
    })
    expect(one({ rkey: '3mquoting0002', embed: embed.record(other) }).payload.quote).not.toBeNull()
  })

  it('takes a quote with images, with a link card, or with a video', () => {
    const quoted = embed.quoted('3mquoted00001')
    const withImages = one({
      rkey: '3mppv4ybm7k2s',
      embed: embed.recordWithMedia(quoted, embed.images({ name: 'a' })),
    })
    expect(withImages.payload.images).toHaveLength(1)
    expect(withImages.payload.quote?.url).toContain('3mquoted00001')

    const withLink = one({
      rkey: '3mjwmbwzlc22m',
      embed: embed.recordWithMedia(
        quoted,
        embed.external({ uri: 'https://example.com/a', title: 'A' })
      ),
    })
    expect(withLink.payload.external?.title).toBe('A')
    expect(withLink.payload.quote).not.toBeNull()

    const withVideo = one({
      rkey: '3mquotevideo1',
      embed: embed.recordWithMedia(quoted, embed.video('v')),
    })
    expect(withVideo.payload.video?.still.src).toBe(at.still('v'))
    expect(withVideo.payload.quote).not.toBeNull()
  })

  it('takes a video as its still frame, with its alt text and shape', () => {
    const item = one({
      rkey: '3mmywjkuq622q',
      text: '#Yarımada #Roadtrip',
      embed: embed.video('ride', { alt: 'Scoot riding on the seacoast' }),
    })
    expect(item.payload.video).toEqual({
      still: {
        src: at.still('ride'),
        alt: 'Scoot riding on the seacoast',
        width: 1080,
        height: 1920,
      },
    })
    expect(item.size).toBe('1x2')

    const silent = one({
      rkey: '3m7videoonly2',
      text: '',
      embed: embed.video('quiet', { aspectRatio: undefined }),
    })
    expect(silent.payload.text).toBe('')
    expect(silent.payload.video).toEqual({ still: { src: at.still('quiet'), alt: '' } })
  })

  it('cannot read a post whose embed the card cannot show faithfully', () => {
    expect(reason({ rkey: 'a', embed: embed.video('v', { thumbnail: undefined }) })).toBe(
      'The video has no still frame'
    )
    expect(reason({ rkey: 'a', embed: { $type: 'app.bsky.embed.poll#view' } })).toBe(
      'Its embed (app.bsky.embed.poll#view) is not one the card shows'
    )
    expect(
      reason({ rkey: 'a', embed: embed.recordWithMedia(embed.quoted('q'), { $type: 'x' }) })
    ).toBe('Its embed (x) is not one the card shows')
    expect(reason({ rkey: 'a', embed: embed.external({ uri: 'http://example.com/' }) })).toBe(
      'The link card does not link to https'
    )
    expect(reason({ rkey: 'a', embed: embed.external({ uri: 'not a url' }) })).toBe(
      'The link card has no address'
    )
    expect(reason({ rkey: 'a', embed: { $type: 'app.bsky.embed.images#view' } })).toMatch(
      /^The images cannot be read at images: /
    )
  })

  it('cannot read a post with an image at an address the site does not copy from', () => {
    const images = embed.images({ name: 'a' })
    images.images[0]!.fullsize = 'https://example.com/a.jpg'
    expect(reason({ rkey: 'a', embed: images })).toBe(
      'Image 1 is not at an address the site copies from'
    )
    const link = embed.external({ uri: 'https://example.com/', thumb: at.image('t') })
    expect(reason({ rkey: 'a', embed: link })).toBe(
      "The link card's image is not at an address the site copies from"
    )
    expect(reason({ rkey: 'a', embed: embed.video('v', { thumbnail: at.playlist('v') }) })).toBe(
      "The video's still frame is not at an address the site copies from"
    )
    expect(reason({ rkey: 'a', author: { avatar: 'https://gravatar.com/a' } })).toBe(
      "The author's avatar is not at an address the site copies from"
    )
    const quoted = embed.quoted('q', { author: { avatar: at.image('q', OTHER) } })
    expect(reason({ rkey: 'a', embed: embed.record(quoted) })).toBe(
      "The quoted author's avatar is not at an address the site copies from"
    )
  })

  it('checks the shaped post against the stored schema before it comes in', () => {
    expect(reason({ rkey: 'a', author: { displayName: 'x'.repeat(121) } })).toMatch(
      /^The post cannot be read at payload\.author\.name: /
    )
    expect(reason({ rkey: 'a', embed: embed.external({ uri: 'https://127.0.0.1/a' }) })).toMatch(
      /^The post cannot be read at payload\.external\.url: /
    )
  })

  it('takes an author without an avatar', () => {
    const item = one({ rkey: '3mnoavatar001', author: { avatar: undefined } })
    expect(item.payload.author.avatar).toBeNull()
  })
})

describe('threads, languages, times and counts', () => {
  it('takes the API’s count of the posts that follow a thread’s first post', () => {
    const more = (thread?: { index: number; count: number }) => {
      const item = one({ rkey: '3mthread00001', thread })
      return { threadMore: item.payload.threadMore, incomplete: item.incomplete }
    }
    expect(more({ index: 1, count: 4 })).toEqual({ threadMore: 3, incomplete: undefined })
    expect(more({ index: 1, count: 50 })).toEqual({ threadMore: 49, incomplete: undefined })
    expect(more({ index: 1, count: 1 })).toEqual({ threadMore: 0, incomplete: undefined })
    expect(more({ index: 1, count: 250 })).toEqual({ threadMore: 100, incomplete: undefined })
    // Without it, one page cannot count the thread.
    expect(more(undefined)).toEqual({ threadMore: 0, incomplete: ['threadMore'] })
    const noIndex = feedItem({ rkey: '3mthread00002' })
    noIndex.opThreadPostCount = 5
    expect(page(noIndex).items[0]!.payload.threadMore).toBe(4)
    // A thread card is sized like a text card.
    expect(one({ rkey: '3mthread00003', thread: { index: 1, count: 3 } }).size).toBe('1x1')
  })

  it('lists the owner’s own posts further down their threads, and no other reply', () => {
    const owner = (rkey: string) => postUri(rkey, OWNER)
    const result = page(
      feedItem({
        rkey: '3mcont0000002',
        reply: { parent: owner('3mcont0000001'), root: owner('3mroot0000001') },
      }),
      feedItem({
        rkey: '3mcont0000001',
        reply: { parent: owner('3mroot0000001'), root: owner('3mroot0000001') },
      }),
      // Answering someone else in the owner's thread, and the owner in someone else's.
      feedItem({
        rkey: '3mreply000001',
        reply: { parent: postUri('x', OTHER), root: owner('3mroot0000001') },
      }),
      feedItem({
        rkey: '3mreply000002',
        reply: { parent: owner('3mroot0000009'), root: postUri('y', OTHER) },
      }),
      feedItem({ rkey: '3mroot0000001' }),
      // Older than the cut-off, still read for the count.
      feedItem({
        rkey: '3mcont0000003',
        createdAt: '2025-01-01T00:00:00.000Z',
        reply: { parent: owner('3mroot0000002'), root: owner('3mroot0000002') },
      })
    )
    expect(result.continuations).toEqual([
      { root: '3mroot0000001', rkey: '3mcont0000002' },
      { root: '3mroot0000001', rkey: '3mcont0000001' },
      { root: '3mroot0000002', rkey: '3mcont0000003' },
    ])
    expect(result.skipped).toEqual({ thread: 2, reply: 2, 'before-cutoff': 1 })
  })

  it('sends a post to the trails of the languages it names, or to the default one', () => {
    const trails = (langs: string[] | null, defaultLang: 'tr' | 'en' = 'tr') => {
      const item = readFeedPage(
        { feed: [feedItem({ rkey: '3mlangs000001', langs })] },
        { ...config, defaultLang }
      )!.items[0]!
      return { lang: item.lang, locales: item.locales }
    }
    expect(trails(['tr'])).toEqual({ lang: 'tr', locales: ['tr'] })
    expect(trails(['en'])).toEqual({ lang: 'en', locales: ['en'] })
    expect(trails(['en-GB'])).toEqual({ lang: 'en-GB', locales: ['en'] })
    expect(trails(['en', 'tr'])).toEqual({ lang: 'en', locales: ['tr', 'en'] })
    expect(trails(['de', 'tr'])).toEqual({ lang: 'tr', locales: ['tr'] })
    // A language the site has no trail for stays the post's language; only the trail falls back.
    expect(trails(['de'])).toEqual({ lang: 'de', locales: ['tr'] })
    expect(trails(['ja', 'de'], 'en')).toEqual({ lang: 'ja', locales: ['en'] })
    expect(trails(null)).toEqual({ lang: undefined, locales: ['tr'] })
    expect(trails(null, 'en')).toEqual({ lang: undefined, locales: ['en'] })
    expect(trails([], 'en')).toEqual({ lang: undefined, locales: ['en'] })
    expect(trails(['TR', 'not a tag'])).toEqual({ lang: undefined, locales: ['tr'] })
    expect(trails(['en-!!', 'en'])).toEqual({ lang: 'en', locales: ['en'] })
  })

  it('reads imported posts: second-precision times before the account existed, no languages', () => {
    const item = readFeedPage(
      {
        feed: [
          feedItem({
            rkey: '3lu4l7mdmhsct',
            createdAt: '2019-03-01T08:00:00.000Z',
            langs: null,
            text: 'Eski bir not.',
          }),
        ],
      },
      { ...config, cutoff: null }
    )!.items[0]!
    expect(item).toMatchObject({ occurredAt: '2019-03-01T08:00:00.000Z', locales: ['tr'] })
    expect(item.lang).toBeUndefined()
  })

  it('reads counts that are missing or not counts as zero', () => {
    const item = feedItem({ rkey: '3mcounts00001' })
    const post = item.post as Record<string, unknown>
    delete post.replyCount
    post.repostCount = -1
    post.likeCount = 'many'
    expect(page(item).items[0]!.payload.stats).toEqual({ replies: 0, reposts: 0, likes: 0 })
  })
})
