import { useTranslations } from 'next-intl'
import { formatCount, formatMonthYear } from '@/lib/format'
import type { MapsEntry } from '@/lib/trail'
import { interfaceLang } from '../label'
import { TrailAvatar, TrailImage } from '../TrailImage'
import type { ExternalCardProps } from '../types'
import { filledStars, letterAvatar, thumbnails } from './format'
import { MapsMark, ShareIcon, Stars, ThumbUpIcon } from './icons'
import { MapDrawing } from './MapDrawing'

const THUMB_SIZES = '(min-width: 64rem) 9rem, (min-width: 48rem) 8rem, 38vw'

/**
 * A review as the Maps place panel shows it. Phone and `1x2` stack a map strip over the review;
 * `1x1` leaves the map out; `2x1` puts the map, and the photos, in a column on the right. The text
 * takes the room that is left and clamps to the lines that fit (see `maps.css`).
 */
export function MapsCard({ entry, locale, mediaBaseUrl, priority }: ExternalCardProps<MapsEntry>) {
  const t = useTranslations('Cards.maps')
  const { place, reviewer, rating, text, aspects, photos, likes } = entry.payload
  const ui = interfaceLang(entry, locale)
  const body = text.trim()
  const { shown, more } = thumbnails(photos)
  const where = [place.category, place.locality].filter(Boolean).join(' · ')
  const reviews = reviewer.reviewCount ?? 0
  const credentials = [
    reviewer.localGuide && t('localGuide'),
    reviews > 0 && t('reviews', { count: reviews, formatted: formatCount(reviews, locale) }),
  ].filter(Boolean)

  return (
    <div className="mp-card relative flex min-h-0 flex-1 flex-col gap-2 bg-g-bg pb-3.5 font-google text-[0.8125rem] leading-[1.4] text-g-ink at-1x1:pt-3 at-2x1:grid at-2x1:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] at-2x1:grid-rows-[minmax(0,1fr)_auto] at-2x1:gap-x-3.5 at-2x1:gap-y-1 at-2x1:p-3">
      <span
        aria-hidden="true"
        className="absolute top-2.5 right-2.5 z-10 grid size-7 place-items-center rounded-full bg-white shadow-[0_1px_3px_rgb(0_0_0/0.35)] at-2x1:top-4 at-2x1:right-4"
      >
        <MapsMark className="size-[1.05rem]" />
      </span>

      <MapDrawing
        seed={entry.id}
        className={`mp-map at-1x1:hidden at-2x1:col-start-2 at-2x1:row-start-1 at-2x1:rounded-lg ${
          shown.length ? '' : 'at-2x1:row-span-2'
        }`}
      />

      <div className="mp-main relative flex min-h-0 flex-col gap-2 px-3.5 pt-1 at-1x1:grow at-1x1:pt-0 at-2x1:col-start-1 at-2x1:row-span-2 at-2x1:row-start-1 at-2x1:p-0">
        <div className="shrink-0 at-1x1:pr-8">
          <p className="line-clamp-2 text-base leading-tight font-medium wrap-break-word">
            {place.name}
          </p>
          {where && <p className="mp-where mt-0.5 line-clamp-2 text-xs text-g-dim">{where}</p>}
        </div>

        <div className="flex shrink-0 items-center gap-2 border-t border-g-line pt-2 at-1x1:order-last at-1x1:mt-auto">
          {reviewer.avatar ? (
            <TrailAvatar src={reviewer.avatar} size={30} mediaBaseUrl={mediaBaseUrl} />
          ) : (
            <LetterAvatar name={reviewer.name} />
          )}
          <div className="min-w-0 leading-tight">
            <p className="truncate font-medium">{reviewer.name}</p>
            {credentials.length > 0 && (
              <p lang={ui} className="truncate text-[0.6875rem] text-g-dim">
                {credentials.join(' · ')}
              </p>
            )}
          </div>
        </div>

        <p lang={ui} className="flex shrink-0 items-center gap-1.5 text-xs text-g-dim">
          <Stars rating={rating} className="h-[0.9375rem] w-auto shrink-0" />
          <span className="sr-only">{t('rating', { rating: filledStars(rating) })}</span>
          <time dateTime={entry.occurredAt}>{formatMonthYear(entry.occurredAt, locale)}</time>
        </p>

        {body && (
          <div className="mp-text relative min-h-[1lh] overflow-hidden">
            <p aria-hidden="true" className="invisible wrap-break-word whitespace-pre-line">
              {body}
            </p>
            <div className="mp-text-fit absolute inset-0">
              <p className="wrap-break-word whitespace-pre-line">{body}</p>
            </div>
          </div>
        )}

        {aspects.length > 0 && (
          <p className="mp-aspects flex h-[1lh] shrink-0 flex-wrap overflow-hidden text-xs leading-[1.4] at-1x1:hidden">
            {aspects.map((aspect, i) => (
              <span key={`${aspect.label}-${i}`} className="max-w-full truncate">
                {i > 0 && (
                  <span aria-hidden="true" className="px-1">
                    ·
                  </span>
                )}
                <span className="font-medium">{aspect.label}</span> {aspect.rating}
              </span>
            ))}
          </p>
        )}
      </div>

      {shown.length > 0 && (
        <div className="mp-photos grid shrink-0 grid-cols-2 gap-1 px-3.5 at-2x1:col-start-2 at-2x1:row-start-2 at-2x1:p-0">
          {shown.map((photo, i) => (
            <div key={i} className="relative aspect-[4/3] overflow-hidden rounded-lg bg-g-line">
              <TrailImage
                image={photo}
                mediaBaseUrl={mediaBaseUrl}
                priority={priority && i === 0}
                sizes={THUMB_SIZES}
                fill
                className="object-cover"
              />
              {more > 0 && i === shown.length - 1 && (
                <span className="absolute inset-0 grid place-items-center bg-black/50 text-lg font-medium text-white">
                  <span aria-hidden="true">+{more}</span>
                  <span lang={ui} className="sr-only">
                    {t('morePhotos', { count: more })}
                  </span>
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {likes > 0 && (
        <p lang={ui} className="sr-only">
          {t('likes', { count: likes })}
        </p>
      )}
      <div
        aria-hidden="true"
        lang={ui}
        className="mp-foot mt-auto flex items-center gap-3.5 px-3.5 text-xs text-g-dim at-1x1:hidden at-2x1:hidden"
      >
        <span className="inline-flex items-center gap-1">
          <ThumbUpIcon className="size-4" />
          {likes > 0 && formatCount(likes, locale)}
        </span>
        <span className="inline-flex items-center gap-1">
          <ShareIcon className="size-4" />
          {t('share')}
        </span>
      </div>
    </div>
  )
}

function LetterAvatar({ name }: { name: string }) {
  const { letter, color } = letterAvatar(name)
  return (
    <span
      aria-hidden="true"
      className="grid size-[1.875rem] shrink-0 place-items-center rounded-full text-sm font-medium text-white"
      style={{ backgroundColor: color }}
    >
      {letter}
    </span>
  )
}
