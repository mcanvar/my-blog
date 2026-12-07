import type { ComponentType } from 'react'
import type { ExternalEntry, Placement } from '@/lib/trail'
import type { Locale } from '@/lib/types'
import { CardShell } from './CardShell'
import { cardRegistry } from './registry'
import type { ExternalCardProps } from './types'

export interface ExternalCardOuterProps {
  entry: ExternalEntry
  /** Null in the gallery's phone cell, where the card is one tall cell with no `data-size`. */
  placement: Placement | null
  index: number
  setSize: number
  locale: Locale
  mediaBaseUrl?: string
  priority?: boolean
  headingId?: string
}

/** Loaded lazily by the trail (see `LazyExternalCard`), so pages of posts only never fetch it. */
export function ExternalCard({
  entry,
  placement,
  index,
  setSize,
  locale,
  mediaBaseUrl,
  priority,
  headingId,
}: ExternalCardOuterProps) {
  const Card = cardRegistry[entry.source] as ComponentType<ExternalCardProps<ExternalEntry>>
  return (
    <CardShell
      entry={entry}
      placement={placement}
      index={index}
      setSize={setSize}
      locale={locale}
      headingId={headingId}
    >
      <Card
        entry={entry}
        size={placement?.size ?? '1x2'}
        locale={locale}
        mediaBaseUrl={mediaBaseUrl}
        priority={priority}
      />
    </CardShell>
  )
}
