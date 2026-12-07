import { useTranslations } from 'next-intl'
import { formatShortDate } from '@/lib/format'
import type { YouTubeEntry } from '@/lib/trail'
import { interfaceLang } from '../label'
import { TrailImage } from '../TrailImage'
import type { ExternalCardProps } from '../types'

/** Placeholder until the native Shorts card lands. */
export function YouTubeCard({
  entry,
  locale,
  mediaBaseUrl,
  priority,
}: ExternalCardProps<YouTubeEntry>) {
  const t = useTranslations('Cards.source')

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 bg-yt-bg p-4 font-yt text-yt-ink">
      <p
        lang={interfaceLang(entry, locale)}
        className="flex justify-between gap-2 text-xs text-yt-dim"
      >
        <span>{t('youtube')}</span>
        <time dateTime={entry.occurredAt}>{formatShortDate(entry.occurredAt, locale)}</time>
      </p>
      <p className="line-clamp-3 font-medium">{entry.payload.title}</p>
      <div className="relative min-h-24 flex-1 overflow-hidden rounded-xl bg-black">
        <TrailImage
          image={entry.payload.poster}
          mediaBaseUrl={mediaBaseUrl}
          priority={priority}
          fill
          className="object-cover"
        />
      </div>
    </div>
  )
}
