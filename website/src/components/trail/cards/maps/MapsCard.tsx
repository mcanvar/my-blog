import { useTranslations } from 'next-intl'
import { formatShortDate } from '@/lib/format'
import type { MapsEntry } from '@/lib/trail'
import { interfaceLang } from '../label'
import { TrailImage } from '../TrailImage'
import type { ExternalCardProps } from '../types'

/** Placeholder until the native Maps review card lands. */
export function MapsCard({ entry, locale, mediaBaseUrl, priority }: ExternalCardProps<MapsEntry>) {
  const t = useTranslations('Cards')
  const { place, rating, text, photos } = entry.payload
  const ui = interfaceLang(entry, locale)
  const [photo] = photos

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 bg-g-bg p-4 font-google text-g-ink">
      <p lang={ui} className="flex justify-between gap-2 text-xs text-g-dim">
        <span>{t('source.maps')}</span>
        <time dateTime={entry.occurredAt}>{formatShortDate(entry.occurredAt, locale)}</time>
      </p>
      <p className="font-medium">{place.name}</p>
      <p lang={ui} className="text-xs text-g-dim">
        {t('maps.rating', { rating })}
      </p>
      <p className="line-clamp-5 text-sm leading-snug">{text}</p>
      {photo && (
        <div className="relative min-h-20 flex-1 overflow-hidden rounded-lg">
          <TrailImage
            image={photo}
            mediaBaseUrl={mediaBaseUrl}
            priority={priority}
            fill
            className="object-cover"
          />
        </div>
      )}
    </div>
  )
}
