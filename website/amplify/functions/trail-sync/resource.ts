import { defineFunction, secret } from '@aws-amplify/backend'

/**
 * Pulls connected sources (Bluesky, YouTube) into the ExternalItem table as PENDING: every hour
 * on a schedule, and when an admin runs `syncSource` ("Sync now"); and looks up the YouTube channel
 * the sources page asks about. A run of one source reads for at most about 20 seconds (see
 * SYNC_LIMITS and YOUTUBE_READ_MS), inside the 30 seconds AppSync waits; the schedule runs both
 * sources one after the other, and the timeout leaves room for that and for slow writes. Table
 * names are added in backend.ts.
 *
 * YOUTUBE_API_KEY is an Amplify secret (SSM SecureString), resolved at runtime: it is never in the
 * repo, and a deploy without it works; YouTube then reports that no key is set.
 */
export const trailSync = defineFunction({
  name: 'trail-sync',
  entry: './handler.ts',
  runtime: 22,
  timeoutSeconds: 90,
  memoryMB: 512,
  // Used as a data handler: keep it in the data stack.
  resourceGroupName: 'data',
  logging: { retention: '1 month' },
  schedule: 'every 1h',
  environment: {
    YOUTUBE_API_KEY: secret('YOUTUBE_API_KEY'),
  },
})
