import Link from 'next/link'
import { TrailInbox } from '@/components/admin/timeline/TrailInbox'
import type { CardMessages } from '@/components/admin/timeline/types'
import { PageHeader } from '@/components/admin/ui'
import { INBOX_PAGE_SIZE, inboxPage, pageLinks } from '@/lib/admin/timeline'
import { mediaBaseUrl } from '@/lib/amplify/outputs'
import { adminRepository } from '@/lib/data/admin'
import { TRAIL_ITEM_STATUSES, type TrailItemStatus } from '@/lib/trail/item'
import type { Locale } from '@/lib/types'

export const metadata = { title: 'Timeline' }

const STATUS_NAMES: Record<TrailItemStatus, string> = {
  PENDING: 'Pending',
  APPROVED: 'Approved',
  HIDDEN: 'Hidden',
  GONE: 'Gone',
}
const EMPTY: Record<TrailItemStatus, string> = {
  PENDING: 'Nothing waiting for approval. 🌿',
  APPROVED: 'Nothing approved yet.',
  HIDDEN: 'Nothing hidden.',
  GONE: 'Nothing deleted at its source.',
}

async function loadMessages(): Promise<Record<Locale, CardMessages>> {
  const [tr, en] = await Promise.all([
    import('@/messages/tr.json').then((m) => m.default),
    import('@/messages/en.json').then((m) => m.default),
  ])
  return {
    tr: { Trail: tr.Trail, Cards: tr.Cards },
    en: { Trail: en.Trail, Cards: en.Cards },
  }
}

const href = (status: TrailItemStatus, page = 1) =>
  `/admin/timeline?status=${status}${page > 1 ? `&page=${page}` : ''}`

export default async function TimelinePage({ searchParams }: PageProps<'/admin/timeline'>) {
  const params = await searchParams
  const status: TrailItemStatus = TRAIL_ITEM_STATUSES.includes(params.status as TrailItemStatus)
    ? (params.status as TrailItemStatus)
    : 'PENDING'
  const repo = await adminRepository()
  const [items, counts, messages] = await Promise.all([
    repo.listTrailItems(status),
    Promise.all(TRAIL_ITEM_STATUSES.map(async (s) => [s, await repo.countTrailItems(s)] as const)),
    loadMessages(),
  ])
  const { page, totalPages, start } = inboxPage(items.length, params.page)
  const shown = items.slice(start, start + INBOX_PAGE_SIZE)
  const nothingYet = counts.every(([, count]) => count === 0)

  return (
    <>
      <PageHeader title="Timeline">
        <Link href="/admin/timeline/cards" className="btn-outline">
          Card gallery
        </Link>
      </PageHeader>
      <div className="flex flex-col gap-4 p-4 md:p-6">
        <p className="max-w-prose text-sm text-fern">
          Nothing from a connected source reaches a trail until you approve it here, and what you
          hide stays hidden when the source syncs it again.
        </p>
        <nav className="flex flex-wrap gap-1" aria-label="Timeline status">
          {counts
            .filter(([s, count]) => s !== 'GONE' || count > 0 || s === status)
            .map(([s, count]) => (
              <Link
                key={s}
                href={href(s)}
                aria-current={s === status ? 'page' : undefined}
                className="group rounded-lg border border-line bg-white px-3 py-1.5 text-sm aria-[current=page]:border-nature-dark aria-[current=page]:bg-nature-dark aria-[current=page]:text-white"
              >
                {STATUS_NAMES[s]}{' '}
                <span className="text-fern group-aria-[current=page]:text-[#d5d8d1]">{count}</span>
              </Link>
            ))}
        </nav>
        {items.length > INBOX_PAGE_SIZE && (
          <p className="text-xs text-fern">
            {start + 1}–{start + shown.length} of {items.length}, newest first
          </p>
        )}
        <TrailInbox
          key={`${status}-${page}`}
          items={shown}
          empty={
            nothingYet
              ? 'Nothing here yet. Items arrive when a source is connected.'
              : EMPTY[status]
          }
          messages={messages}
          mediaBaseUrl={mediaBaseUrl}
        />
        {totalPages > 1 && (
          <nav aria-label="Pages" className="flex flex-wrap items-center gap-1 text-sm">
            {page > 1 && (
              <Link href={href(status, page - 1)} className="btn-outline px-3 py-1.5">
                Previous
              </Link>
            )}
            {pageLinks(page, totalPages).map((n, i) =>
              n === null ? (
                <span key={`gap-${i}`} aria-hidden="true" className="px-1 text-fern">
                  …
                </span>
              ) : (
                <Link
                  key={n}
                  href={href(status, n)}
                  aria-current={n === page ? 'page' : undefined}
                  aria-label={`Page ${n}`}
                  className="min-w-9 rounded-lg border border-line bg-white px-3 py-1.5 text-center aria-[current=page]:border-nature-dark aria-[current=page]:bg-nature-dark aria-[current=page]:text-white"
                >
                  {n}
                </Link>
              )
            )}
            {page < totalPages && (
              <Link href={href(status, page + 1)} className="btn-outline px-3 py-1.5">
                Next
              </Link>
            )}
          </nav>
        )}
      </div>
    </>
  )
}
