import { defineFunction } from '@aws-amplify/backend'

/**
 * Pulls connected sources (Bluesky) into the ExternalItem table as PENDING: every hour on a
 * schedule, and when an admin runs `syncSource` ("Sync now"). A run reads for at most about 20
 * seconds (see SYNC_LIMITS), inside the 30 seconds AppSync waits; the timeout leaves room for a
 * slow write. Table names are added in backend.ts.
 */
export const trailSync = defineFunction({
  name: 'trail-sync',
  entry: './handler.ts',
  runtime: 22,
  timeoutSeconds: 60,
  memoryMB: 512,
  // Used as a data handler: keep it in the data stack.
  resourceGroupName: 'data',
  logging: { retention: '1 month' },
  schedule: 'every 1h',
})
