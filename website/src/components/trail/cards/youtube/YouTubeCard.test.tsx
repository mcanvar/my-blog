import { NextIntlClientProvider } from 'next-intl'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildFixtureTrail, publicTrailEntries } from '@/lib/data/fixtures/trail'
import { defaultSettings, site } from '@/lib/site'
import { CARD_SIZES, type ExternalEntry, type YouTubeEntry } from '@/lib/trail'
import en from '@/messages/en.json'
import tr from '@/messages/tr.json'
import { ExternalCard } from '../ExternalCard'
import { PreviewContext } from '../preview-context'

const items = buildFixtureTrail(defaultSettings)
const entries = (['tr', 'en'] as const).flatMap((locale) =>
  publicTrailEntries(items, locale)
    .filter((entry): entry is YouTubeEntry => entry.source === 'youtube')
    .map((entry) => ({ entry, locale }))
)

function render(entry: ExternalEntry, locale: 'tr' | 'en', preview = false) {
  const wrap = (card: ReactNode) => (preview ? <PreviewContext value>{card}</PreviewContext> : card)
  return CARD_SIZES.map((size) =>
    renderToStaticMarkup(
      <NextIntlClientProvider
        locale={locale}
        messages={locale === 'en' ? en : tr}
        timeZone={site.timeZone}
      >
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

describe('YouTube cards', () => {
  it('are on both trails in both kinds', () => {
    for (const locale of ['tr', 'en'] as const) {
      const kinds = entries.filter((e) => e.locale === locale).map((e) => e.entry.payload.kind)
      expect(new Set(kinds), locale).toEqual(new Set(['short', 'video']))
    }
  })

  it('offer one control on the trail, which plays the video here, and load nothing from YouTube', () => {
    for (const { entry, locale } of entries) {
      const html = render(entry, locale)
      const buttons = html.match(/<button\b/g) ?? []
      expect(buttons, entry.id).toHaveLength(CARD_SIZES.length)
      expect(html).toContain('class="ext-card-action cursor-pointer"')
      const name = locale === 'en' ? 'here, in YouTube’s player' : 'YouTube oynatıcısında oynat'
      expect(html).toContain(name)
      expect(html).not.toMatch(/<a\b/)
      expect(html).not.toMatch(/<iframe\b/)
      expect(html).not.toMatch(/youtube-nocookie|ytimg|ggpht/)
    }
  })

  it('link to the original in the admin’s preview instead, and never play there', () => {
    for (const { entry, locale } of entries) {
      const html = render(entry, locale, true)
      expect(html).not.toMatch(/<button\b/)
      expect(html).not.toMatch(/<iframe\b/)
      const links = [...html.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map((m) => m[1])
      expect(links, entry.id).toEqual(Array(CARD_SIZES.length).fill(entry.href))
    }
  })

  it('keep the video’s own text in its language and the interface words in the visitor’s', () => {
    const video = entries.find((e) => e.entry.id === 'youtube:videoCopied')!
    const html = render(video.entry, 'tr')
    expect(html).toContain('<article class="ext-card"')
    expect(html).toContain('lang="tr"')
    expect(html).toContain('Süre: 6 dakika 48 saniye')
    expect(html).toContain('736 görüntüleme')
    const quiet = {
      ...video.entry,
      payload: { ...video.entry.payload, stats: { views: 0, likes: 0 } },
    }
    const none = render(quiet, 'tr')
    expect(none).not.toContain('görüntüleme')
    expect(none).not.toMatch(/>0</)
  })
})
