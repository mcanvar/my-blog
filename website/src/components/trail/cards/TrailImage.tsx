import Image from 'next/image'
import { resolveMediaUrl } from '@/lib/content/media'
import type { TrailImage as TrailImageData } from '@/lib/trail'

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

/** An entry's image from the site's CDN; inline fixture images skip the optimizer. */
export function TrailImage({
  image,
  mediaBaseUrl,
  fill,
  sizes = CARD_SIZES,
  priority,
  className,
}: TrailImageProps) {
  const src = resolveMediaUrl(image.src, mediaBaseUrl)
  const common = {
    src,
    sizes,
    className,
    unoptimized: src.startsWith('data:'),
    loading: priority ? ('eager' as const) : undefined,
  }
  return fill ? (
    <Image {...common} alt={image.alt} fill />
  ) : (
    <Image {...common} alt={image.alt} width={image.width} height={image.height} />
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
  const style = { width: size, height: size }
  if (!src) {
    return (
      <span
        aria-hidden="true"
        className={`block shrink-0 rounded-full bg-stone ${className}`}
        style={style}
      />
    )
  }
  const url = resolveMediaUrl(src, mediaBaseUrl)
  return (
    <Image
      src={url}
      alt=""
      width={size}
      height={size}
      unoptimized={url.startsWith('data:')}
      className={`shrink-0 rounded-full object-cover ${className}`}
      style={style}
    />
  )
}
