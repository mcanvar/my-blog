'use client'

import { useTranslations } from 'next-intl'
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react'
import { formatWeekdayDate } from '@/lib/format'
import type { PhotosEntry } from '@/lib/trail'
import type { Locale } from '@/lib/types'
import { interfaceLang } from '../label'
import { TrailImage } from '../TrailImage'
import { captionLines } from './layout'
import { CameraIcon, ChevronIcon, CloseIcon } from './marks'

interface PhotosViewerProps {
  entry: PhotosEntry
  locale: Locale
  mediaBaseUrl?: string
  open: boolean
  /** After the dialog has closed, however it was closed. */
  onClose: () => void
}

/**
 * A modal dialog showing the entry's photos one at a time, large, on a dark backdrop, from the
 * first. Its content exists only while it is open: the gallery renders many cards, each with its
 * own dialog.
 */
export function PhotosViewer({ entry, locale, mediaBaseUrl, open, onClose }: PhotosViewerProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const [index, setIndex] = useState(0)
  const pressedEmpty = useRef(false)
  const count = entry.payload.photos.length

  useEffect(() => {
    const dialog = ref.current
    if (!open || !dialog) return
    if (!dialog.open) dialog.showModal()
    const root = document.documentElement
    const overflow = root.style.overflow
    root.style.overflow = 'hidden'
    // The trail turns the wheel into sideways scrolling; over the viewer it must not reach it.
    const onWheel = (event: WheelEvent) => {
      event.stopPropagation()
      if (!event.ctrlKey) event.preventDefault()
    }
    dialog.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      dialog.removeEventListener('wheel', onWheel)
      root.style.overflow = overflow
      if (dialog.open) dialog.close()
    }
  }, [open])

  const go = (step: number) => setIndex((i) => (i + step + count) % count)

  // Arrow keys page here, wherever focus is in the dialog, and never reach the trail.
  const onKeyDown = (event: KeyboardEvent) => {
    if (count < 2) return
    const keys: Record<string, () => void> = {
      ArrowLeft: () => go(-1),
      ArrowRight: () => go(1),
      Home: () => setIndex(0),
      End: () => setIndex(count - 1),
    }
    const action = keys[event.key]
    if (!action) return
    event.preventDefault()
    action()
  }

  // A click on the dark around the photo closes, unless it began on something else (a drag from
  // the photo, or selecting the caption).
  const isEmpty = (event: MouseEvent) => {
    const target = event.target as HTMLElement
    return target === event.currentTarget || target.dataset.dismiss !== undefined
  }

  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      aria-labelledby={open ? headingId : undefined}
      className="gp-viewer font-google"
      onKeyDown={onKeyDown}
      onClose={() => {
        if (ref.current?.open) return
        setIndex(0)
        onClose()
      }}
      onPointerDown={(event) => {
        pressedEmpty.current = isEmpty(event)
      }}
      onClick={(event) => {
        if (pressedEmpty.current && isEmpty(event)) ref.current?.close()
      }}
    >
      {open && (
        <ViewerContent
          entry={entry}
          locale={locale}
          mediaBaseUrl={mediaBaseUrl}
          headingId={headingId}
          index={index}
          go={go}
          close={() => ref.current?.close()}
        />
      )}
    </dialog>
  )
}

const CONTROL =
  'grid size-11 cursor-pointer place-items-center rounded-full text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white'

interface ViewerContentProps {
  entry: PhotosEntry
  locale: Locale
  mediaBaseUrl?: string
  headingId: string
  index: number
  go: (step: number) => void
  close: () => void
}

function ViewerContent({
  entry,
  locale,
  mediaBaseUrl,
  headingId,
  index,
  go,
  close,
}: ViewerContentProps) {
  const t = useTranslations('Cards.photos')
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const { photos, camera } = entry.payload
  const count = photos.length
  const photo = photos[index]!
  const lang = interfaceLang(entry, locale)
  const { heading, place } = captionLines(entry.payload)
  const date = formatWeekdayDate(entry.occurredAt, locale)

  const onPointerDown = (event: PointerEvent) => {
    swipe.current = event.pointerType === 'mouse' ? null : { x: event.clientX, y: event.clientY }
  }
  const onPointerUp = (event: PointerEvent) => {
    const start = swipe.current
    swipe.current = null
    if (!start || count < 2) return
    const dx = event.clientX - start.x
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(event.clientY - start.y)) go(dx < 0 ? 1 : -1)
  }

  const box = {
    // As large as the stage allows, never beyond the photo's own size.
    width: `min(100cqw, ${photo.width}px, calc(100cqh * ${(photo.width / photo.height).toFixed(4)}))`,
    aspectRatio: `${photo.width} / ${photo.height}`,
  }

  return (
    <div className="flex h-full flex-col">
      <div data-dismiss className="flex items-center justify-between gap-4 p-2 md:p-3">
        {count > 1 ? (
          <p
            lang={lang}
            aria-live="polite"
            aria-atomic="true"
            className="pl-2 text-sm text-white/80 tabular-nums"
          >
            <span aria-hidden="true">
              {index + 1} / {count}
            </span>
            <span className="sr-only">
              {t('position', { current: index + 1, total: count })}: {photo.alt}
            </span>
          </p>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={close}
          className={`${CONTROL} hover:bg-white/15`}
          aria-label={t('close')}
        >
          <CloseIcon className="size-6" />
        </button>
      </div>

      <div data-dismiss className="relative flex min-h-0 flex-1">
        <div
          data-dismiss
          className="[container-type:size] flex min-w-0 flex-1 touch-pan-y touch-pinch-zoom items-center justify-center md:mx-20"
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            swipe.current = null
          }}
        >
          <div className="relative" style={box}>
            <TrailImage
              key={index}
              image={photo}
              mediaBaseUrl={mediaBaseUrl}
              fill
              sizes="100vw"
              priority
              className="object-contain"
            />
          </div>
        </div>
        {count > 1 && (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              className={`${CONTROL} absolute top-1/2 left-2 -translate-y-1/2 bg-black/45 hover:bg-black/70 md:left-4 md:bg-white/10 md:hover:bg-white/20`}
              aria-label={t('previous')}
            >
              <ChevronIcon direction="left" className="size-7" />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              className={`${CONTROL} absolute top-1/2 right-2 -translate-y-1/2 bg-black/45 hover:bg-black/70 md:right-4 md:bg-white/10 md:hover:bg-white/20`}
              aria-label={t('next')}
            >
              <ChevronIcon direction="right" className="size-7" />
            </button>
          </>
        )}
      </div>

      <div
        data-dismiss
        className="mx-auto flex w-full max-w-3xl flex-col items-center gap-1 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] text-center leading-snug md:pb-6"
      >
        <h2 id={headingId} className="text-base font-medium md:text-lg">
          {heading ?? (
            <time lang={lang} dateTime={entry.occurredAt}>
              {date}
            </time>
          )}
        </h2>
        {heading && (
          <p className="text-sm text-white/75">
            <time lang={lang} dateTime={entry.occurredAt}>
              {date}
            </time>
            {place && (
              <>
                <span aria-hidden="true"> · </span>
                {place}
              </>
            )}
          </p>
        )}
        {camera && (
          <p className="flex items-center gap-1.5 text-xs text-white/75">
            <CameraIcon className="size-4 shrink-0" />
            <span className="sr-only" lang={lang}>
              {t('camera')}:{' '}
            </span>
            {camera}
          </p>
        )}
      </div>
    </div>
  )
}
