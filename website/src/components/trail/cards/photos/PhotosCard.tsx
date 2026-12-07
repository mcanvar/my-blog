'use client'

import { useTranslations } from 'next-intl'
import { useRef, useState, type CSSProperties } from 'react'
import { formatCount, formatShortDate, formatWeekdayDate } from '@/lib/format'
import type { PhotosEntry } from '@/lib/trail'
import { interfaceLang } from '../label'
import { TrailImage } from '../TrailImage'
import type { ExternalCardProps } from '../types'
import { captionLines, imageSizes, momentGrids, momentTiles, TILE_AREAS } from './layout'
import { CameraIcon, Pinwheel, PinwheelBadge } from './marks'
import { PhotosViewer } from './PhotosViewer'

const ZOOM = 'transition duration-500 group-hover:scale-[1.03]'

/**
 * A Google Photos entry: one photo full bleed, or a "moment" as a mosaic of up to five. It has no
 * page to link to, so a stretched button (the shell's `ext-card-action`, under the content) opens
 * the photos in a viewer on the site.
 */
export function PhotosCard({
  entry,
  size,
  locale,
  mediaBaseUrl,
  priority,
}: ExternalCardProps<PhotosEntry>) {
  const t = useTranslations('Cards.photos')
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const { title, place, photos } = entry.payload
  const moment = photos.length > 1
  const name = title ?? place ?? formatShortDate(entry.occurredAt, locale)
  const props = { entry, size, locale, mediaBaseUrl, priority }

  return (
    <>
      <div
        className={`group relative flex min-h-0 flex-1 flex-col overflow-hidden font-google ${
          moment ? '@container gap-2.5 bg-g-bg p-3 text-g-ink' : 'bg-neutral-800 text-white'
        }`}
      >
        <button
          ref={button}
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          className="ext-card-action cursor-zoom-in"
        >
          <span className="sr-only" lang={interfaceLang(entry, locale)}>
            {t('open', { count: photos.length, title: name })}
          </span>
        </button>
        {moment ? <Moment {...props} /> : <Single {...props} />}
      </div>
      <PhotosViewer
        entry={entry}
        locale={locale}
        mediaBaseUrl={mediaBaseUrl}
        open={open}
        onClose={() => {
          setOpen(false)
          button.current?.focus({ preventScroll: true })
        }}
      />
    </>
  )
}

function Single({ entry, size, locale, mediaBaseUrl, priority }: ExternalCardProps<PhotosEntry>) {
  const t = useTranslations('Cards.photos')
  const { camera } = entry.payload
  const photo = entry.payload.photos[0]!
  const { heading, place } = captionLines(entry.payload)
  const lang = interfaceLang(entry, locale)

  return (
    <>
      <TrailImage
        image={photo}
        mediaBaseUrl={mediaBaseUrl}
        fill
        sizes={imageSizes(size, 'photo')}
        priority={priority}
        className={`object-cover ${ZOOM}`}
      />
      <PinwheelBadge />
      <div className="gp-scrim absolute inset-x-0 bottom-0 flex flex-col gap-0.5 px-3.5 pt-16 pb-3.5 leading-[1.3]">
        {heading && (
          <p className="line-clamp-3 text-base font-medium text-balance at-short:line-clamp-2">
            {heading}
          </p>
        )}
        <p className="truncate text-xs text-white/90">
          <time lang={lang} dateTime={entry.occurredAt}>
            {formatShortDate(entry.occurredAt, locale)}
          </time>
          {place && (
            <>
              <span aria-hidden="true"> · </span>
              {place}
            </>
          )}
        </p>
        {camera && (
          <p className="mt-2 flex items-center gap-1.5 border-t border-white/30 pt-2 text-[0.6875rem] leading-[1.35] text-white/90 at-short:hidden">
            <CameraIcon className="size-4 shrink-0" />
            <span className="truncate">
              <span className="sr-only" lang={lang}>
                {t('camera')}:{' '}
              </span>
              {camera}
            </span>
          </p>
        )}
      </div>
    </>
  )
}

function Moment({ entry, size, locale, mediaBaseUrl, priority }: ExternalCardProps<PhotosEntry>) {
  const t = useTranslations('Cards.photos')
  const { title, place, photos, total } = entry.payload
  const { tiles, more } = momentTiles(photos, total)
  const grids = momentGrids(tiles)
  const lang = interfaceLang(entry, locale)

  return (
    <>
      <div className="flex items-start gap-2">
        <p className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm leading-tight at-wide:flex-row at-wide:items-baseline at-wide:gap-2">
          {title && (
            <span className="hidden max-w-[45%] shrink-0 truncate font-medium @min-[30rem]:block">
              {title}
            </span>
          )}
          <time lang={lang} dateTime={entry.occurredAt} className="shrink-0 font-medium">
            {formatWeekdayDate(entry.occurredAt, locale)}
          </time>
          <span className="flex min-w-0 text-[0.8125rem] whitespace-pre text-g-dim">
            {place && (
              <>
                <span className="truncate">{place}</span>
                <span aria-hidden="true"> · </span>
              </>
            )}
            <span lang={lang} className="shrink-0">
              {t('count', { count: total })}
            </span>
          </span>
        </p>
        <Pinwheel className="size-5 shrink-0" />
      </div>
      <div
        className="grid min-h-0 flex-1 gap-1 overflow-hidden rounded-lg [grid-template:var(--gp-phone)] at-2x1:[grid-template:var(--gp-2x1)] at-1x2:[grid-template:var(--gp-1x2)] at-2x2:[grid-template:var(--gp-2x2)]"
        style={
          {
            '--gp-phone': grids.phone,
            '--gp-1x2': grids['1x2'],
            '--gp-2x1': grids['2x1'],
            '--gp-2x2': grids['2x2'],
          } as CSSProperties
        }
      >
        {tiles.map((photo, i) => (
          <div
            key={i}
            className="relative min-h-0 min-w-0 overflow-hidden bg-g-line"
            style={{ gridArea: TILE_AREAS[i] }}
          >
            <TrailImage
              image={photo}
              mediaBaseUrl={mediaBaseUrl}
              fill
              sizes={imageSizes(size, i === 0 ? 'lead' : 'tile')}
              priority={priority && i === 0}
              className={`object-cover ${ZOOM}`}
            />
            {more > 0 && i === tiles.length - 1 && (
              <span className="absolute inset-0 grid place-items-center bg-black/55 text-lg font-medium text-white">
                <span aria-hidden="true">+{formatCount(more, locale)}</span>
                <span className="sr-only" lang={lang}>
                  {t('more', { count: more })}
                </span>
              </span>
            )}
          </div>
        ))}
      </div>
    </>
  )
}
