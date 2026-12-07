import { useTranslations } from 'next-intl'
import { formatShortDate } from '@/lib/format'
import type { BlueskyEntry } from '@/lib/trail'
import { interfaceLang } from '../label'
import { TrailImage } from '../TrailImage'
import type { ExternalCardProps } from '../types'

/** Placeholder until the native Bluesky card lands. */
export function BlueskyCard({
  entry,
  locale,
  mediaBaseUrl,
  priority,
}: ExternalCardProps<BlueskyEntry>) {
  const t = useTranslations('Cards.source')
  const { text, images, external } = entry.payload
  const image = images[0] ?? external?.thumb ?? null

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 bg-bsky-bg p-4 font-bsky text-bsky-ink">
      <p
        lang={interfaceLang(entry, locale)}
        className="flex justify-between gap-2 text-xs text-bsky-dim"
      >
        <span>{t('bluesky')}</span>
        <time dateTime={entry.occurredAt}>{formatShortDate(entry.occurredAt, locale)}</time>
      </p>
      <p className="line-clamp-6 text-[0.9375rem] leading-snug whitespace-pre-line">{text}</p>
      {image && (
        <div className="relative min-h-24 flex-1 overflow-hidden rounded-xl">
          <TrailImage
            image={image}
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
