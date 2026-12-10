'use client'

import { useTranslations } from 'next-intl'
import { sizeSpan, type CardSize, type TrailEntry } from '@/lib/trail'
import type { Locale } from '@/lib/types'
import { PostCard } from '../PostCard'
import { ExternalCard } from './ExternalCard'
import { PreviewContext } from './preview-context'

/** One grid column and one row of the trail, as CSS lengths. */
export interface PreviewCell {
  column: string
  row: string
}

/** A phone shows one tall cell with no `data-size`, so only the unprefixed styles apply. */
export const PHONE_CELL = { width: '22rem', height: '36rem' } as const

interface CardPreviewProps {
  entry: TrailEntry
  /** Null for the phone cell. */
  size: CardSize | null
  cell: PreviewCell
  locale: Locale
  /** Unique on the page: the same entry shows once per size. */
  headingId: string
  tone?: number
  mediaBaseUrl?: string
}

/**
 * A card in a cell of exactly one trail size, rendered with the trail's own components and CSS
 * (the card gallery and the approval inbox), as a visitor sees it before acting on it: nothing
 * it does loads from elsewhere (see `PreviewContext`). Needs a `NextIntlClientProvider` above it.
 */
export function CardPreview({
  entry,
  size,
  cell,
  locale,
  headingId,
  tone = 1,
  mediaBaseUrl,
}: CardPreviewProps) {
  const t = useTranslations('Trail')
  const placement = size ? { column: 1, row: 1 as const, size } : null
  const span = size ? sizeSpan(size) : null
  const grid = span
    ? {
        gridTemplateColumns: `repeat(${span.columns}, ${cell.column})`,
        gridTemplateRows: `repeat(${span.rows}, ${cell.row})`,
      }
    : { gridTemplateColumns: PHONE_CELL.width, gridTemplateRows: PHONE_CELL.height }

  return (
    <div className="grid gap-4" style={grid}>
      {entry.source === 'post' ? (
        <PostCard
          entry={entry}
          placement={placement ?? undefined}
          headingId={headingId}
          index={0}
          setSize={1}
          tone={tone}
          tall={!size || size === '1x2'}
          minutesLabel={t('minutes', { minutes: entry.post.readingMinutes })}
          mediaBaseUrl={mediaBaseUrl}
        />
      ) : (
        <PreviewContext value>
          <ExternalCard
            entry={entry}
            placement={placement}
            headingId={headingId}
            index={0}
            setSize={1}
            locale={locale}
            mediaBaseUrl={mediaBaseUrl}
          />
        </PreviewContext>
      )}
    </div>
  )
}
