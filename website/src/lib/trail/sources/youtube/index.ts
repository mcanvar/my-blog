import type { StoredYouTubePayload } from '../../entry'
import { storedYouTubePayloadSchema } from '../../schemas'
import type { SourceAdapter } from '../adapter'
import { youtubeMedia } from './media'
import { pullYouTube } from './pull'
import { youtubeConfigSchema, type YouTubeConfig } from './videos'

export {
  CHANNEL_INPUT,
  lookUpChannel,
  NO_KEY,
  readChannelQuery,
  type ChannelLookup,
  type ChannelQuery,
  type YouTubeChannel,
} from './channel'
export { withKind } from './kind'
export { drawnPicture, youtubeMedia } from './media'
export {
  DEFAULT_PULL_LIMITS,
  pullYouTube,
  YOUTUBE_API,
  type YouTubeLimits,
  type YouTubePull,
  type YouTubePullContext,
} from './pull'
export { CHANNEL_ID_PATTERN, youtubeMediaKey } from './urls'
export {
  durationSeconds,
  kindByRule,
  readChannel,
  SHORT_MAX_SECONDS,
  youtubeConfigSchema,
  type Channel,
  type YouTubeConfig,
  type YouTubeIncoming,
  type YouTubeNote,
  type YouTubeSkip,
} from './videos'

/** The owner's YouTube Shorts and videos, pulled from the YouTube Data API v3 with a key. */
export const youtubeAdapter: SourceAdapter<YouTubeConfig, StoredYouTubePayload> = {
  source: 'youtube',
  intake: 'pull',
  config: youtubeConfigSchema,
  payload: storedYouTubePayloadSchema,
  pull: pullYouTube,
  media(payload) {
    const { media, refused } = youtubeMedia(payload)
    return refused.length > 0 ? null : media
  },
}
