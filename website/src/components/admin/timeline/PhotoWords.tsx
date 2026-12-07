'use client'

import { TrailImage } from '@/components/trail/cards/TrailImage'
import type { TrailImage as TrailImageData } from '@/lib/trail'
import type { PhotoCaptions } from '@/lib/trail/item'
import { CAPTION_LIMITS } from '@/lib/trail/schemas'
import type { Locale } from '@/lib/types'

export const TRAIL_NAMES: Record<Locale, string> = { tr: 'Turkish', en: 'English' }

interface PhotoWordsProps {
  locale: Locale
  photos: TrailImageData[]
  captions: PhotoCaptions
  onChange: (captions: PhotoCaptions) => void
  mediaBaseUrl?: string
  disabled?: boolean
}

/** A photo's words for one trail: title, place, and an alt text beside each photo. */
export function PhotoWords({
  locale,
  photos,
  captions,
  onChange,
  mediaBaseUrl,
  disabled,
}: PhotoWordsProps) {
  const alt = (i: number, value: string) =>
    onChange({ ...captions, alts: captions.alts.map((a, n) => (n === i ? value : a)) })

  return (
    <fieldset
      disabled={disabled}
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-line px-3 pt-1 pb-3"
    >
      <legend className="px-1 text-xs font-semibold">
        Words on the {TRAIL_NAMES[locale]} trail
      </legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs text-fern">
          Title
          <input
            lang={locale}
            value={captions.title ?? ''}
            maxLength={CAPTION_LIMITS.title}
            onChange={(e) => onChange({ ...captions, title: e.target.value })}
            className="field bg-white"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs text-fern">
          Place
          <input
            lang={locale}
            value={captions.place ?? ''}
            maxLength={CAPTION_LIMITS.place}
            onChange={(e) => onChange({ ...captions, place: e.target.value })}
            className="field bg-white"
          />
        </label>
      </div>
      {photos.map((photo, i) => (
        <div key={i} className="flex items-start gap-3">
          <span className="relative mt-5 size-16 shrink-0 overflow-hidden rounded-md bg-stone">
            <TrailImage
              image={{ ...photo, alt: '' }}
              mediaBaseUrl={mediaBaseUrl}
              fill
              sizes="4rem"
              className="object-cover"
            />
          </span>
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-fern">
            {photos.length === 1 ? 'Alt text' : `Alt text, photo ${i + 1} of ${photos.length}`}
            <textarea
              lang={locale}
              rows={2}
              value={captions.alts[i] ?? ''}
              maxLength={CAPTION_LIMITS.alt}
              aria-required="true"
              aria-invalid={!captions.alts[i]?.trim() || undefined}
              onChange={(e) => alt(i, e.target.value)}
              className="field bg-white aria-invalid:border-[#b08a2e]"
            />
          </label>
        </div>
      ))}
    </fieldset>
  )
}
