import type { ComponentType } from 'react'
import type { ExternalEntry, ExternalSource } from '@/lib/trail'
import { BlueskyCard } from './bluesky/BlueskyCard'
import { MapsCard } from './maps/MapsCard'
import { PhotosCard } from './photos/PhotosCard'
import type { ExternalCardProps } from './types'
import { YouTubeCard } from './youtube/YouTubeCard'

type CardRegistry = {
  [S in ExternalSource]: ComponentType<ExternalCardProps<Extract<ExternalEntry, { source: S }>>>
}

/** The card for each source. Adding a source is one folder and one line here. */
export const cardRegistry: CardRegistry = {
  bluesky: BlueskyCard,
  youtube: YouTubeCard,
  'google-photos': PhotosCard,
  'google-maps': MapsCard,
}
