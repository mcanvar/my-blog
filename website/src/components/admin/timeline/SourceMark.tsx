import { Butterfly } from '@/components/trail/cards/bluesky/icons'
import { MapsMark } from '@/components/trail/cards/maps/icons'
import { Pinwheel } from '@/components/trail/cards/photos/marks'
import { ShortsMark } from '@/components/trail/cards/youtube/icons'
import type { ExternalSource } from '@/lib/trail'

export const SOURCE_NAMES: Record<ExternalSource, string> = {
  bluesky: 'Bluesky',
  youtube: 'YouTube Shorts',
  'google-photos': 'Google Photos',
  'google-maps': 'Google Maps',
}

/** The platform's mark beside its name; decorative. */
export function SourceMark({ source, className }: { source: ExternalSource; className: string }) {
  switch (source) {
    case 'bluesky':
      return <Butterfly className={`text-[#1083fe] ${className}`} />
    case 'youtube':
      return <ShortsMark className={className} />
    case 'google-photos':
      return <Pinwheel className={className} />
    case 'google-maps':
      return <MapsMark className={className} />
  }
}
