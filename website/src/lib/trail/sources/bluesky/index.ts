import type { StoredBlueskyPayload } from '../../entry'
import { storedBlueskyPayloadSchema } from '../../schemas'
import type { SourceAdapter } from '../adapter'
import { blueskyConfigSchema, type BlueskyConfig } from './feed'
import { blueskyMedia } from './media'
import { pullBluesky } from './pull'

export { blueskyConfigSchema, readFeedPage } from './feed'
export type { BlueskyConfig, BlueskyIncoming, BlueskyNote, BlueskySkip, FeedPage } from './feed'
export { lookUpAccount, type AccountLookup, type BlueskyAccount } from './profile'
export { BLUESKY_API, DEFAULT_PULL_LIMITS, pullBluesky, type BlueskyPull } from './pull'
export { incomingThreadCount, syncedThreadMore, threadCount, type ThreadCount } from './threads'
export { blueskyMediaKey } from './urls'

/** The owner's Bluesky posts, pulled from the public API. */
export const blueskyAdapter: SourceAdapter<BlueskyConfig, StoredBlueskyPayload> = {
  source: 'bluesky',
  intake: 'pull',
  config: blueskyConfigSchema,
  payload: storedBlueskyPayloadSchema,
  pull: pullBluesky,
  media(payload) {
    const { media, refused } = blueskyMedia(payload)
    return refused.length > 0 ? null : media
  },
}
