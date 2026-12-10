'use client'

import type { ImageProps } from 'next/image'
import { createContext, type ComponentType } from 'react'
import { resolveMediaUrl } from '@/lib/content/media'
import { isDataImage, isMediaPath, isSiteAvatar } from '@/lib/trail/media-src'

/** What the browser loads for an image source, and how. */
export interface ImageSource {
  src: string
  /** Inline and remote images skip the optimizer. */
  unoptimized: boolean
  referrerPolicy?: 'no-referrer'
  /** What renders it instead of next/image: the admin's preview, which may fail to load it. */
  as?: ComponentType<ImageProps>
}

export type ImageSourceResolver = (
  src: string,
  kind: 'image' | 'avatar',
  mediaBaseUrl?: string
) => ImageSource | null

/**
 * The site's own images only: its media CDN, inline images, and its own avatar. Anything else is
 * not rendered, whatever the data says, so a public card can never load an image from elsewhere.
 */
export const siteImageSource: ImageSourceResolver = (src, kind, mediaBaseUrl) => {
  if (isMediaPath(src)) return { src: resolveMediaUrl(src, mediaBaseUrl), unoptimized: false }
  if (isDataImage(src)) return { src, unoptimized: true }
  if (kind === 'avatar' && isSiteAvatar(src)) return { src, unoptimized: false }
  return null
}

/** How cards resolve their images. Only the admin's preview provides another resolver. */
export const ImageSourceContext = createContext<ImageSourceResolver>(siteImageSource)
