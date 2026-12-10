import { blankSourceState, type PullSource, type SourceState } from '../../trail/sync/state'
import { FIXTURE_BLUESKY_DID } from './trail/bluesky'

/** The invented Bluesky account the fixture source is connected to (see `bluesky-feed.ts`). */
export const FIXTURE_ACCOUNT = {
  did: FIXTURE_BLUESKY_DID,
  handle: 'bs.mcanvar.dev',
  name: 'Mevlüt Canvar',
}

/** Where the fixture source starts: the newest few posts of the invented feed come in. */
export const FIXTURE_CUTOFF = '2026-11-26T00:00:00.000Z'

/**
 * The fixture store's sources: Bluesky connected to the invented account, never synced; YouTube
 * not connected (its invented channel is in `youtube-api.ts`).
 */
export function fixtureSources(): { [S in PullSource]?: SourceState<S> } {
  return {
    bluesky: {
      ...blankSourceState('bluesky'),
      enabled: true,
      settings: { ...FIXTURE_ACCOUNT, cutoff: FIXTURE_CUTOFF, defaultLang: 'tr' },
      configuredAt: '2026-12-01T09:00:00.000Z',
    },
  }
}
