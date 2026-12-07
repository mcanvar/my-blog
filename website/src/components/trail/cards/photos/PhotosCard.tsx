import { useTranslations } from 'next-intl'
import { formatShortDate } from '@/lib/format'
import type { PhotosEntry } from '@/lib/trail'
import { TrailImage } from '../TrailImage'
import type { ExternalCardProps } from '../types'

/** Placeholder until the native Photos card (and its viewer) lands. */
export function PhotosCard({
  entry,
  locale,
  mediaBaseUrl,
  priority,
}: ExternalCardProps<PhotosEntry>) {
  const t = useTranslations('Cards')
  const { title, place, photos, total } = entry.payload
  const [photo] = photos

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-g-bg font-google text-g-ink">
      {photo && (
        <div className="relative min-h-0 flex-1">
          <TrailImage
            image={photo}
            mediaBaseUrl={mediaBaseUrl}
            priority={priority}
            fill
            className="object-cover"
          />
        </div>
      )}
      <div className="flex flex-col gap-0.5 p-4">
        <p className="flex justify-between gap-2 text-xs text-g-dim">
          <span>{t('source.photos')}</span>
          <time dateTime={entry.occurredAt}>{formatShortDate(entry.occurredAt, locale)}</time>
        </p>
        {(title ?? place) && <p className="truncate font-medium">{title ?? place}</p>}
        {total > 1 && <p className="text-xs text-g-dim">{t('photos.count', { count: total })}</p>}
      </div>
    </div>
  )
}
