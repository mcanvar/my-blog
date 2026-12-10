import Link from 'next/link'
import { createTranslator, NextIntlClientProvider } from 'next-intl'
import { Pagination } from '@/components/admin/Pagination'
import { RemoteMediaPreview } from '@/components/admin/timeline/RemoteMediaPreview'
import { PageHeader } from '@/components/admin/ui'
import { CardPreview, type PreviewCell } from '@/components/trail/cards/CardPreview'
import { cardLabel } from '@/components/trail/cards/label'
import { INBOX_PAGE_SIZE, inboxPage } from '@/lib/admin/timeline'
import { mediaBaseUrl } from '@/lib/amplify/outputs'
import { listTrailPreviews, type TrailItemPreview } from '@/lib/data/admin/trail'
import { getPostSummaries } from '@/lib/data/public'
import { site } from '@/lib/site'
import {
  cardSizes,
  PACKED_POST_TONES,
  type CardSize,
  type PostEntry,
  type TrailSource,
} from '@/lib/trail'
import { toPostEntry } from '@/lib/trail/entries'
import { LOCALES, type Locale } from '@/lib/types'

export const metadata = { title: 'Card gallery' }

const THEMES = ['light', 'dark'] as const
const CELLS = {
  compact: { column: '13rem', row: '15.5rem' },
  typical: { column: '16rem', row: '20rem' },
  roomy: { column: '19rem', row: '26rem' },
} satisfies Record<string, PreviewCell>
const SOURCES = ['all', 'post', 'bluesky', 'youtube', 'google-photos', 'google-maps'] as const
const SOURCE_NAMES: Record<(typeof SOURCES)[number], string> = {
  all: 'All',
  post: 'Posts',
  bluesky: 'Bluesky',
  youtube: 'YouTube',
  'google-photos': 'Google Photos',
  'google-maps': 'Google Maps',
}

interface View {
  locale: Locale
  theme: (typeof THEMES)[number]
  cell: keyof typeof CELLS
  source: (typeof SOURCES)[number]
}

function pick<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback
}

/** Another view starts on its first page. */
function href(view: View, change: Partial<View>, page = 1): string {
  const query = new URLSearchParams({
    ...view,
    ...change,
    ...(page > 1 ? { page: `${page}` } : {}),
  })
  return `/admin/timeline/cards?${query}`
}

async function loadMessages(locale: Locale) {
  const messages =
    locale === 'tr'
      ? (await import('@/messages/tr.json')).default
      : (await import('@/messages/en.json')).default
  return { Trail: messages.Trail, Cards: messages.Cards }
}

/** One post with a cover if the fixtures have one, and one without. */
function samplePosts(posts: Awaited<ReturnType<typeof getPostSummaries>>): PostEntry[] {
  const withoutCover = posts.find((post) => !post.cover)
  const second =
    posts.find((post) => post.cover) ?? posts.find((post) => !post.cover && post !== withoutCover)
  return [second, withoutCover].filter((post) => post !== undefined).map(toPostEntry)
}

interface Group {
  key: string
  source: TrailSource
  status: string | null
  entry: TrailItemPreview['entry'] | PostEntry
  problem: string | null
  tone: number
}

export default async function CardGalleryPage({
  searchParams,
}: PageProps<'/admin/timeline/cards'>) {
  const params = await searchParams
  const view: View = {
    locale: pick(params.locale, LOCALES, 'tr'),
    theme: pick(params.theme, THEMES, 'light'),
    cell: pick(params.cell, Object.keys(CELLS) as (keyof typeof CELLS)[], 'typical'),
    source: pick(params.source, SOURCES, 'all'),
  }
  const [items, posts, messages] = await Promise.all([
    listTrailPreviews(view.locale),
    getPostSummaries(view.locale),
    loadMessages(view.locale),
  ])
  const t = createTranslator({ locale: view.locale, messages, namespace: 'Cards.label' })

  const groups: Group[] = [
    ...items.map((item) => ({
      key: item.entry.id,
      source: item.entry.source,
      status: item.status,
      entry: item.entry,
      problem: item.problem,
      tone: 1,
    })),
    ...samplePosts(posts).map((entry, i) => ({
      key: entry.id,
      source: 'post' as const,
      status: null,
      entry,
      problem: null,
      tone: PACKED_POST_TONES[i % PACKED_POST_TONES.length]!,
    })),
  ].filter((group) => view.source === 'all' || group.source === view.source)
  // Every card at every size: a page at a time, as in the inbox.
  const { page, totalPages, start } = inboxPage(groups.length, params.page)
  const shown = groups.slice(start, start + INBOX_PAGE_SIZE)
  const cell = CELLS[view.cell]

  const controls: { label: string; key: keyof View; options: readonly string[] }[] = [
    { label: 'Trail', key: 'locale', options: LOCALES },
    { label: 'Theme', key: 'theme', options: THEMES },
    { label: 'Cell size', key: 'cell', options: Object.keys(CELLS) },
    { label: 'Source', key: 'source', options: SOURCES },
  ]

  return (
    <>
      <PageHeader title="Card gallery" />
      <div className="flex flex-wrap gap-x-6 gap-y-3 border-b border-line px-6 py-4">
        {controls.map((control) => (
          <nav key={control.key} aria-label={control.label} className="flex items-center gap-1">
            <span className="mr-1 text-xs text-fern">{control.label}</span>
            {control.options.map((option) => (
              <Link
                key={option}
                href={href(view, { [control.key]: option })}
                aria-current={view[control.key] === option ? 'true' : undefined}
                className="rounded-lg border border-line bg-white px-2.5 py-1 text-sm aria-[current=true]:border-nature-dark aria-[current=true]:bg-nature-dark aria-[current=true]:text-white"
              >
                {control.key === 'source' ? SOURCE_NAMES[option as View['source']] : option}
              </Link>
            ))}
          </nav>
        ))}
      </div>

      <div data-theme={view.theme} className="flex flex-col gap-10 bg-paper p-6 text-ink">
        {items.length === 0 && (
          <p className="text-sm text-fern">
            No external entries yet. They appear here once a source is connected.
          </p>
        )}
        <NextIntlClientProvider
          locale={view.locale}
          messages={messages}
          timeZone={site.timeZone}
          formats={{}}
        >
          <RemoteMediaPreview>
            {shown.map((group, n) => {
              const sizes: (CardSize | null)[] = [...cardSizes(group.entry), null]
              return (
                <section key={group.key} className="flex flex-col gap-3">
                  <div>
                    <h2 className="flex flex-wrap items-baseline gap-2 font-bold">
                      {SOURCE_NAMES[group.source]}
                      {group.status && (
                        <span className="rounded-full border border-current px-2 text-xs font-semibold text-fern">
                          {group.status}
                        </span>
                      )}
                    </h2>
                    <p className="text-sm text-fern">
                      {/* An entry the schema refuses may lack what the label reads. */}
                      {!group.problem && (
                        <>
                          <span lang={view.locale}>
                            {group.entry.source === 'post'
                              ? group.entry.post.title
                              : cardLabel(group.entry, t, view.locale)}
                          </span>{' '}
                          ·{' '}
                        </>
                      )}
                      <code>{group.entry.id}</code>
                    </p>
                  </div>
                  {group.problem ? (
                    <p className="text-sm">
                      <strong>The trail drops this entry:</strong> {group.problem}
                    </p>
                  ) : (
                    <div className="flex flex-wrap items-start gap-6">
                      {sizes.map((size, i) => (
                        <figure key={size ?? 'phone'} className="relative flex flex-col gap-2">
                          <figcaption className="text-xs text-fern">
                            {group.source} · {size ?? 'phone'}
                            {i === 0 && ' · default'}
                          </figcaption>
                          <CardPreview
                            entry={group.entry}
                            size={size}
                            cell={cell}
                            locale={view.locale}
                            headingId={`card-${n}-${size ?? 'phone'}`}
                            tone={group.tone}
                            mediaBaseUrl={mediaBaseUrl}
                          />
                        </figure>
                      ))}
                    </div>
                  )}
                </section>
              )
            })}
          </RemoteMediaPreview>
        </NextIntlClientProvider>
      </div>
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-4">
          <p className="text-xs text-fern">
            Entries {start + 1}–{start + shown.length} of {groups.length}
          </p>
          <Pagination page={page} totalPages={totalPages} href={(n) => href(view, {}, n)} />
        </div>
      )}
    </>
  )
}
