'use client'

import Image, { type ImageProps } from 'next/image'
import { useState, type ReactNode } from 'react'
import {
  ImageSourceContext,
  siteImageSource,
  type ImageSourceResolver,
} from '@/components/trail/cards/image-source'
import { blueskyMediaKind, blueskyPreviewUrl } from '@/lib/trail/sources/bluesky/urls'
import { youtubeMediaKind } from '@/lib/trail/sources/youtube/urls'

const UNAVAILABLE: Record<'bluesky' | 'youtube', string> = {
  bluesky: 'Could not load from Bluesky',
  youtube: 'Could not load from YouTube',
}

/** The source an address of an image not copied yet is at. */
const sourceOf = (src: unknown) =>
  typeof src === 'string' && youtubeMediaKind(src) ? 'youtube' : 'bluesky'

/**
 * A remote image in the preview. Its source may be out of reach, or the image deleted there (an
 * item that can then never be copied): its box shows a note instead, at the same size. The note
 * sits at the top, clear of a video's play mark and the ALT badge. React replays an error that
 * happened before the page hydrated, so `onError` sees every failure.
 */
function PreviewImage({ alt, fill, width, height, ...props }: ImageProps) {
  const [failed, setFailed] = useState(false)
  const unavailable = UNAVAILABLE[sourceOf(props.src)]
  if (!failed) {
    return (
      <Image
        {...props}
        alt={alt}
        {...(fill ? { fill } : { width, height })}
        onError={() => setFailed(true)}
      />
    )
  }
  return (
    <span
      role="img"
      aria-label={alt ? `${alt}. ${unavailable}.` : `${unavailable}.`}
      className={`flex items-start justify-center overflow-hidden bg-bsky-line p-3 text-center text-xs leading-4 text-bsky-ink ${fill ? 'absolute inset-0' : ''}`}
      style={fill ? undefined : { width: Number(width), height: Number(height) }}
    >
      <span aria-hidden="true">{unavailable}</span>
    </span>
  )
}

/** A remote avatar in the preview: the plain disc of a person without one when it fails. */
function PreviewAvatar({ alt, className, style, ...props }: ImageProps) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <span
        aria-hidden="true"
        className={`block shrink-0 rounded-full bg-stone ${className ?? ''}`}
        style={style}
      />
    )
  }
  return (
    <Image
      {...props}
      alt={alt}
      className={className}
      style={style}
      onError={() => setFailed(true)}
    />
  )
}

/**
 * Images of a pending item that are not copied yet load straight from Bluesky or YouTube: only
 * the exact shapes the adapters accept, with no referrer. The admin's pages are
 * `Cross-Origin-Embedder-Policy: credentialless` (see `src/proxy.ts`), so no cookie goes along
 * either. Public pages never render this.
 */
const previewImageSource: ImageSourceResolver = (src, kind, mediaBaseUrl) => {
  const site = siteImageSource(src, kind, mediaBaseUrl)
  if (site) return site
  const youtube = youtubeMediaKind(src)
  if (!blueskyMediaKind(src) && !youtube) return null
  if (youtube && (youtube === 'avatar') !== (kind === 'avatar')) return null
  return {
    src: youtube ? src : blueskyPreviewUrl(src),
    unoptimized: true,
    referrerPolicy: 'no-referrer',
    as: kind === 'avatar' ? PreviewAvatar : PreviewImage,
  }
}

/** Cards inside preview a stored item, which may still point at its source's images. */
export function RemoteMediaPreview({ children }: { children: ReactNode }) {
  return <ImageSourceContext value={previewImageSource}>{children}</ImageSourceContext>
}
