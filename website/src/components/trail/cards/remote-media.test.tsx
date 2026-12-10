import { NextIntlClientProvider } from 'next-intl'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { RemoteMediaPreview } from '@/components/admin/timeline/RemoteMediaPreview'
import { buildFixtureTrail } from '@/lib/data/fixtures/trail'
import { site, defaultSettings } from '@/lib/site'
import { CARD_SIZES, type ExternalEntry } from '@/lib/trail'
import { withCopies, withCopiesForPreview } from '@/lib/trail/copies'
import en from '@/messages/en.json'
import tr from '@/messages/tr.json'
import { ExternalCard } from './ExternalCard'

const REMOTE = /(?:cdn|video)\.bsky\.app|i\.ytimg\.com|yt3\.ggpht\.com/
const items = buildFixtureTrail(defaultSettings)
/** Every fixture item that still points at Bluesky or YouTube, as the admin previews it. */
const previews = items
  .filter((item) => REMOTE.test(JSON.stringify(item.entry)))
  .map((item) => ({ item, entry: withCopiesForPreview(item.entry, item.copies) }))

function render(entry: ExternalEntry, wrap: (card: ReactNode) => ReactNode = (card) => card) {
  const locale = entry.lang === 'en' ? 'en' : 'tr'
  const messages = locale === 'en' ? en : tr
  return CARD_SIZES.map((size) =>
    renderToStaticMarkup(
      <NextIntlClientProvider locale={locale} messages={messages} timeZone={site.timeZone}>
        {wrap(
          <ExternalCard
            entry={entry}
            placement={{ column: 1, row: 1, size }}
            index={0}
            setSize={1}
            locale={locale}
          />
        )}
      </NextIntlClientProvider>
    )
  ).join('\n')
}

/** Every image source in the markup, with its referrer policy. */
function images(html: string) {
  return [...html.matchAll(/<img\b[^>]*>/g)].map(([tag]) => ({
    src: /\ssrc="([^"]*)"/.exec(tag)?.[1] ?? '',
    referrerPolicy: /\sreferrerPolicy="([^"]*)"/i.exec(tag)?.[1] ?? null,
  }))
}

describe('cards and Bluesky’s and YouTube’s own images', () => {
  it('has fixtures that point at Bluesky and YouTube, with and without copies', () => {
    for (const source of ['bluesky', 'youtube']) {
      const of = previews.filter(({ item }) => item.entry.source === source)
      expect(of.length, source).toBeGreaterThan(3)
      expect(of.some(({ item }) => item.copies)).toBe(true)
      expect(of.some(({ item }) => !item.copies)).toBe(true)
    }
  })

  it('never renders them on a public card, whatever the entry holds', () => {
    for (const { item, entry } of previews) {
      const html = render(entry)
      expect(html, item.id).not.toMatch(REMOTE)
      // The rest of the card is still there.
      expect(html).toContain('<article')
    }
  })

  it('renders them in the admin’s preview, sending no referrer', () => {
    for (const { item, entry } of previews) {
      const remote = images(
        render(entry, (card) => <RemoteMediaPreview>{card}</RemoteMediaPreview>)
      ).filter((image) => REMOTE.test(image.src))
      if (!item.copies) expect(remote.length, item.id).toBeGreaterThan(0)
      for (const image of remote) expect(image.referrerPolicy, image.src).toBe('no-referrer')
    }
  })

  it('renders no other address in the admin’s preview either', () => {
    const { entry } = previews.find(({ entry }) => entry.source === 'bluesky')!
    if (entry.source !== 'bluesky') throw new Error('Not Bluesky')
    const elsewhere = {
      ...entry,
      payload: {
        ...entry.payload,
        author: { ...entry.payload.author, avatar: 'https://example.com/avatar.png' },
        images: [{ src: 'https://cdn.bsky.app/img/a.jpg', alt: 'A', width: 4, height: 3 }],
        video: null,
        external: null,
      },
    }
    const html = render(elsewhere, (card) => <RemoteMediaPreview>{card}</RemoteMediaPreview>)
    expect(images(html).map((image) => image.src)).toEqual([])
    expect(html).not.toContain('example.com')
  })

  it('renders no YouTube address but its exact shapes in the admin’s preview', () => {
    const { entry } = previews.find(({ entry }) => entry.source === 'youtube')!
    if (entry.source !== 'youtube') throw new Error('Not YouTube')
    const elsewhere = {
      ...entry,
      payload: {
        ...entry.payload,
        kind: 'video' as const,
        channel: { ...entry.payload.channel, avatar: 'https://i.ytimg.com/vi/a/b.jpg' },
        thumbnail: { src: 'https://i.ytimg.com/an/a/image.jpg', alt: '', width: 4, height: 3 },
        frame: null,
      },
    }
    const html = render(elsewhere, (card) => <RemoteMediaPreview>{card}</RemoteMediaPreview>)
    expect(images(html).map((image) => image.src)).toEqual([])
    // A thumbnail's address is no avatar, and an avatar's no picture.
    const swapped = {
      ...entry,
      payload: {
        ...entry.payload,
        kind: 'video' as const,
        channel: {
          ...entry.payload.channel,
          avatar: 'https://i.ytimg.com/vi/videoCopied/hqdefault.jpg',
        },
        thumbnail: {
          src: 'https://yt3.ggpht.com/fixturechannelavatar00=s240-c-k-c0x00ffffff-no-rj',
          alt: '',
          width: 4,
          height: 3,
        },
      },
    }
    const other = render(swapped, (card) => <RemoteMediaPreview>{card}</RemoteMediaPreview>)
    expect(images(other).map((image) => image.src)).toEqual([])
  })

  it('renders the site’s own avatar as an avatar only', () => {
    const { entry } = previews.find(({ entry }) => entry.source === 'bluesky')!
    if (entry.source !== 'bluesky') throw new Error('Not Bluesky')
    const avatar = defaultSettings.avatarUrl
    const odd = {
      ...entry,
      payload: {
        ...entry.payload,
        author: { ...entry.payload.author, avatar: null },
        images: [{ src: avatar, alt: 'A', width: 80, height: 80 }],
        video: null,
        external: null,
        quote: null,
      },
    }
    expect(render(odd)).not.toContain('gravatar')
  })

  it('renders the site’s own images the same way in both', () => {
    const approved = items.filter((item) => item.status === 'APPROVED').slice(0, 12)
    for (const item of approved) {
      const shown = withCopies(item.entry, item.copies)!
      expect(render(shown, (card) => <RemoteMediaPreview>{card}</RemoteMediaPreview>)).toBe(
        render(shown)
      )
    }
  })
})
