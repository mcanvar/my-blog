import Link from 'next/link'
import { pageLinks } from '@/lib/admin/timeline'

/** Links to the pages of a long list: previous, the pages around this one, next. */
export function Pagination({
  page,
  totalPages,
  href,
}: {
  page: number
  totalPages: number
  href: (page: number) => string
}) {
  if (totalPages <= 1) return null
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center gap-1 text-sm">
      {page > 1 && (
        <Link href={href(page - 1)} className="btn-outline px-3 py-1.5">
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
            href={href(n)}
            aria-current={n === page ? 'page' : undefined}
            aria-label={`Page ${n}`}
            className="min-w-9 rounded-lg border border-line bg-white px-3 py-1.5 text-center aria-[current=page]:border-nature-dark aria-[current=page]:bg-nature-dark aria-[current=page]:text-white"
          >
            {n}
          </Link>
        )
      )}
      {page < totalPages && (
        <Link href={href(page + 1)} className="btn-outline px-3 py-1.5">
          Next
        </Link>
      )}
    </nav>
  )
}
