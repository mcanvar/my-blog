import Image from 'next/image'
import { useContext } from 'react'
import type { TrailImage as TrailImageData } from '@/lib/trail'
import { ImageSourceContext } from './image-source'

/** A card fills one column on desktop and most of a phone screen. */
const CARD_SIZES = '(min-width: 64rem) 19rem, (min-width: 48rem) 17rem, 76vw'

interface TrailImageProps {
  image: TrailImageData
  mediaBaseUrl?: string
  /** Fill the positioned parent (object-fit is up to the className) instead of the image's own size. */
  fill?: boolean
  sizes?: string
  priority?: boolean
  className?: string
}

/**
 * An entry's image from the site's CDN; inline fixture images skip the optimizer. A source the
 * site does not serve renders nothing (see `ImageSourceContext`).
 */
export function TrailImage({
  image,
  mediaBaseUrl,
  fill,
  sizes = CARD_SIZES,
  priority,
  className,
}: TrailImageProps) {
  const source = useContext(ImageSourceContext)(image.src, 'image', mediaBaseUrl)
  if (!source) return null
  const Img = source.as ?? Image
  const common = {
    src: source.src,
    sizes,
    className,
    unoptimized: source.unoptimized,
    referrerPolicy: source.referrerPolicy,
    loading: priority ? ('eager' as const) : undefined,
  }
  return fill ? (
    <Img {...common} alt={image.alt} fill />
  ) : (
    <Img {...common} alt={image.alt} width={image.width} height={image.height} />
  )
}

interface TrailAvatarProps {
  src: string | null
  /** Rendered size in pixels. */
  size: number
  mediaBaseUrl?: string
  className?: string
}

/** A person's avatar, decorative next to their name; a plain disc when there is none. */
export function TrailAvatar({ src, size, mediaBaseUrl, className = '' }: TrailAvatarProps) {
  const resolve = useContext(ImageSourceContext)
  const source = src ? resolve(src, 'avatar', mediaBaseUrl) : null
  const style = { width: size, height: size }
  if (!source) {
    return (
      <span
        aria-hidden="true"
        className={`block shrink-0 rounded-full bg-stone ${className}`}
        style={style}
      />
    )
  }
  const Img = source.as ?? Image
  return (
    <Img
      src={source.src}
      alt=""
      width={size}
      height={size}
      unoptimized={source.unoptimized}
      referrerPolicy={source.referrerPolicy}
      className={`shrink-0 rounded-full object-cover ${className}`}
      style={style}
    />
  )
}
