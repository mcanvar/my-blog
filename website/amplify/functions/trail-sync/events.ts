import { lookUpChannel } from '../../../src/lib/trail/sources/youtube/channel'
import {
  isPullSource,
  PULL_SOURCES,
  syncSource,
  type SyncContext,
  type SyncOutcome,
} from '../../../src/lib/trail/sync'

/**
 * Amplify Gen 2 invokes a function handler with `{ typeName, fieldName, arguments, identity, ... }`
 * (fieldName at the top level); the schedule invokes it without a field.
 */
export interface SyncEvent {
  fieldName?: string
  info?: { fieldName?: string }
  arguments?: Record<string, unknown>
}

/** What `syncSource` returns: the run's counts as JSON text. */
export interface SyncRun {
  source: string
  ran: boolean
  result: string | null
  error: string | null
}

/** What `lookUpYouTubeChannel` returns: the channel, or why there is none. Never the key. */
export interface ChannelAnswer {
  ok: boolean
  channelId: string | null
  name: string | null
  handle: string | null
  reason: string | null
  error: string | null
}

const toRun = ({ source, ran, result, error }: SyncOutcome): SyncRun => ({
  source,
  ran,
  result: result ? JSON.stringify(result) : null,
  error,
})

/**
 * "Sync now" runs one source and returns what it did; a lookup asks YouTube for one channel with
 * the key only this function has. The schedule runs every source that is on, one after another;
 * one that fails is logged and the next one still runs.
 */
export async function handleSyncEvent(
  event: SyncEvent | null | undefined,
  context: SyncContext
): Promise<SyncRun | ChannelAnswer | void> {
  const fieldName = event?.fieldName ?? event?.info?.fieldName
  if (fieldName === 'syncSource') {
    const source = event?.arguments?.source
    if (!isPullSource(source)) {
      return {
        source: String(source).slice(0, 40),
        ran: false,
        result: null,
        error: 'Unknown source.',
      }
    }
    return toRun(await syncSource(source, 'manual', context))
  }
  if (fieldName === 'lookUpYouTubeChannel') {
    const lookup = await lookUpChannel({
      query: event?.arguments?.channel,
      fetch: context.fetch,
      secret: context.secrets?.youtube,
    })
    context.log({
      outcome: 'channel_lookup',
      ok: lookup.ok,
      reason: lookup.ok ? null : lookup.reason,
    })
    return lookup.ok
      ? { ok: true, ...lookup.channel, reason: null, error: null }
      : {
          ok: false,
          channelId: null,
          name: null,
          handle: null,
          reason: lookup.reason,
          error: lookup.error,
        }
  }
  if (fieldName) throw new Error(`Unknown field ${fieldName.slice(0, 60)}`)
  for (const source of PULL_SOURCES) {
    try {
      await syncSource(source, 'schedule', context)
    } catch (error) {
      context.log({
        outcome: 'sync_error',
        from: source,
        kind: 'crash',
        error: error instanceof Error ? error.name : 'unknown',
      })
    }
  }
}
