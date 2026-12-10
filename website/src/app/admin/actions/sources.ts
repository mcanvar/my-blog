'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'
import { requireAdmin } from '@/lib/auth/admin'
import { adminRepository } from '@/lib/data/admin'
import { getDataSource } from '@/lib/data/source'
import { lookUpAccount, type AccountLookup } from '@/lib/trail/sources/bluesky'
import { DID_PATTERN } from '@/lib/trail/sources/bluesky/urls'
import {
  CHANNEL_INPUT,
  readChannelQuery,
  type ChannelLookup,
} from '@/lib/trail/sources/youtube/channel'
import type { SyncOutcome } from '@/lib/trail/sync/run'
import {
  blueskySettingsSchema,
  HANDLE_PATTERN,
  youtubeSettingsSchema,
  type PullSource,
} from '@/lib/trail/sync/state'

export type SourceActionResult = { ok: true } | { ok: false; error: string }
export type SyncActionResult = ({ ok: true } & SyncOutcome) | { ok: false; error: string }

const actorSchema = z
  .string()
  .max(300)
  .transform((value) => value.trim().replace(/^@/, '').toLowerCase())
  .pipe(z.union([z.string().regex(HANDLE_PATTERN), z.string().regex(DID_PATTERN)]))

const saveSchema = z.strictObject({
  enabled: z.boolean(),
  // The page always sets a cut-off, in UTC.
  settings: blueskySettingsSchema.extend({ cutoff: z.iso.datetime() }).strict(),
})

const youtubeSaveSchema = z.strictObject({
  enabled: z.boolean(),
  settings: youtubeSettingsSchema.extend({ cutoff: z.iso.datetime() }).strict(),
})

/**
 * Bluesky's public API with fixtures is the invented account (`fixtures/bluesky-feed.ts`), so the
 * page and its tests never leave the machine.
 */
async function blueskyFetch(): Promise<typeof fetch> {
  if (getDataSource() === 'fixtures')
    return (await import('@/lib/data/fixtures/bluesky-feed')).fixtureBlueskyFetch
  return fetch
}

/**
 * Who a handle belongs to, so the owner can confirm it is their account before saving. The only
 * request the sources page makes outside AWS: to public.api.bsky.app, with a timeout.
 */
export async function lookUpBlueskyAction(handle: string): Promise<AccountLookup> {
  await requireAdmin()
  const parsed = actorSchema.safeParse(handle)
  if (!parsed.success) return { ok: false, error: 'Enter a handle such as name.bsky.social.' }
  return lookUpAccount(parsed.data, await blueskyFetch())
}

export async function saveBlueskySourceAction(input: unknown): Promise<SourceActionResult> {
  await requireAdmin()
  const parsed = saveSchema.safeParse(input)
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path.at(-1)
    return {
      ok: false,
      error:
        field === 'cutoff'
          ? 'Choose a cut-off date and time.'
          : 'Look up the account again, then save.',
    }
  }
  await (await adminRepository()).saveSourceSettings('bluesky', parsed.data)
  refresh()
  return { ok: true }
}

/** Runs one sync now and returns what it did; the page and the inbox count show it at once. */
async function syncNow(source: PullSource): Promise<SyncActionResult> {
  await requireAdmin()
  const repo = await adminRepository()
  try {
    const outcome = await repo.syncSource(source)
    refresh()
    return { ok: true, ...outcome }
  } catch (error) {
    console.error('syncSource failed', error instanceof Error ? error.message : error)
    return {
      ok: false,
      error:
        'The sync did not answer in time or could not start. It may still be running: reload this page in a minute to see its result.',
    }
  }
}

export async function syncBlueskyAction(): Promise<SyncActionResult> {
  return syncNow('bluesky')
}

/**
 * Which channel the owner means, so he can confirm it is his before saving. The sync function
 * asks YouTube (it holds the API key; this server never does), with one request.
 */
export async function lookUpYouTubeAction(channel: string): Promise<ChannelLookup> {
  await requireAdmin()
  if (typeof channel !== 'string' || !readChannelQuery(channel))
    return { ok: false, reason: 'input', error: CHANNEL_INPUT }
  try {
    return await (await adminRepository()).lookUpYouTubeChannel(channel.trim())
  } catch (error) {
    console.error('lookUpYouTubeChannel failed', error instanceof Error ? error.message : error)
    return {
      ok: false,
      reason: 'failed',
      error: 'The sync function did not answer. Try again in a minute.',
    }
  }
}

export async function saveYouTubeSourceAction(input: unknown): Promise<SourceActionResult> {
  await requireAdmin()
  const parsed = youtubeSaveSchema.safeParse(input)
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path.at(-1)
    return {
      ok: false,
      error:
        field === 'cutoff'
          ? 'Choose a cut-off date and time.'
          : 'Look up the channel again, then save.',
    }
  }
  await (await adminRepository()).saveSourceSettings('youtube', parsed.data)
  refresh()
  return { ok: true }
}

export async function syncYouTubeAction(): Promise<SyncActionResult> {
  return syncNow('youtube')
}
