import { useTranslations } from 'next-intl'
import { useContext, type ReactNode } from 'react'
import type { ExternalEntry, Placement } from '@/lib/trail'
import type { Locale } from '@/lib/types'
import { cardLabel, interfaceLang } from './label'
import { placementStyle } from './placement'
import { hasOwnAction, PreviewContext } from './preview-context'

interface CardShellProps {
  entry: ExternalEntry
  /** Null outside a packed chapter (the gallery's phone cell): no position, no `data-size`. */
  placement: Placement | null
  index: number
  setSize: number
  locale: Locale
  /** Where one entry shows more than once on a page (the gallery), a unique heading id. */
  headingId?: string
  children: ReactNode
}

/**
 * The article every external card sits in: its place on the grid, its feed position, and one
 * stretched link to the original, named by a visually hidden heading. Without `href`, or for a
 * card that plays its item on the site, the heading stays and the card brings its own stretched
 * button, with the class `ext-card-action`.
 */
export function CardShell({
  entry,
  placement,
  index,
  setSize,
  locale,
  headingId,
  children,
}: CardShellProps) {
  const t = useTranslations('Cards.label')
  const preview = useContext(PreviewContext)
  const id = headingId ?? `card-${entry.id}`
  const label = cardLabel(entry, t, locale)
  const headingLang = interfaceLang(entry, locale)
  const link = hasOwnAction(entry, preview) ? null : entry.href

  return (
    <article
      className="ext-card"
      style={placement ? placementStyle(placement) : undefined}
      lang={entry.lang}
      data-index={index}
      data-size={placement?.size}
      data-source={entry.source}
      aria-posinset={index + 1}
      aria-setsize={setSize}
      aria-labelledby={id}
    >
      {link ? (
        <h2 id={id} lang={headingLang}>
          <a href={link} target="_blank" rel="noopener noreferrer" className="ext-card-action">
            <span className="sr-only">{label}</span>
          </a>
        </h2>
      ) : (
        <h2 id={id} lang={headingLang} className="sr-only">
          {label}
        </h2>
      )}
      <div className="ext-card-content">{children}</div>
    </article>
  )
}
