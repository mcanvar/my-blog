#!/usr/bin/env tsx
/**
 * Runs the YouTube adapter's `pull` against the real YouTube Data API v3 and checks everything it
 * produces, the way the sync and the trail would use it. Read-only; nothing is stored. Not a test:
 * it needs a key, which it reads from the environment and never prints.
 *
 *   YOUTUBE_API_KEY=… YOUTUBE_CHANNEL_ID=UC… npx tsx scripts/check-youtube-pull.ts \
 *     [--cutoff 2025-08-04T12:00:00Z] [--default-lang tr] [--pages 20] [--json out.json]
 *
 * Prints what the run read (quota, pages, items by kind and trail, what it left out and why),
 * how YouTube's undocumented Shorts list behaved (did it answer, is it newest first, where does it
 * disagree with the rule), and every item that fails a check, with the reason. Exits 1 when any
 * item fails a check or the run stopped with an error.
 */
import { writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { withCopies, type MediaCopies } from '../src/lib/trail/copies'
import { publicEntry } from '../src/lib/trail/item'
import { externalEntrySchema, storedEntrySchema } from '../src/lib/trail/schemas'
import { incomingEntry } from '../src/lib/trail/sources/adapter'
import {
  durationSeconds,
  kindByRule,
  pullYouTube,
  youtubeAdapter,
  youtubeConfigSchema,
  type YouTubeConfig,
  type YouTubeIncoming,
} from '../src/lib/trail/sources/youtube'
import { youtubeMediaKind } from '../src/lib/trail/sources/youtube/urls'

const { values } = parseArgs({
  options: {
    cutoff: { type: 'string' },
    'default-lang': { type: 'string', default: 'tr' },
    pages: { type: 'string', default: '20' },
    json: { type: 'string' },
  },
})

const key = process.env.YOUTUBE_API_KEY?.trim() ?? ''
const parsed = youtubeConfigSchema.safeParse({
  channelId: process.env.YOUTUBE_CHANNEL_ID?.trim(),
  cutoff: values.cutoff ?? null,
  defaultLang: values['default-lang'],
})
if (!key || !parsed.success) {
  console.error(
    'Set YOUTUBE_API_KEY and YOUTUBE_CHANNEL_ID (UC…); --cutoff must be an ISO time with its offset.'
  )
  process.exit(2)
}

/** Every answer the API gave, by the list or resource asked for. Never the key. */
interface Asked {
  resource: string
  playlist: string | null
  page: string | null
  status: number
  answer: unknown
}
const asked: Asked[] = []
const recording: typeof fetch = async (input, init) => {
  const response = await fetch(input, init)
  const url = new URL(String(input))
  const text = await response.clone().text()
  let answer: unknown
  try {
    answer = JSON.parse(text)
  } catch {
    answer = text.slice(0, 200)
  }
  asked.push({
    resource: url.pathname.split('/').pop()!,
    playlist: url.searchParams.get('playlistId'),
    page: url.searchParams.get('pageToken'),
    status: response.status,
    answer,
  })
  return response
}

async function main(config: YouTubeConfig) {
  const pages = Number(values.pages)
  const result = await pullYouTube({
    config,
    cursor: null,
    fetch: recording,
    secret: key,
    limits: { pages, shortsPages: pages, pauseMs: 300 },
  })

  const scrub = (text: string) => text.split(key).join('[key]')
  const problems: { id: string; problem: string }[] = []
  const fail = (id: string, problem: string) => problems.push({ id, problem })

  // ---- Every item: storable, its media of known shapes, public with copies and not without
  for (const item of result.items) {
    const entry = incomingEntry('youtube', item)
    const stored = storedEntrySchema.safeParse(entry)
    if (!stored.success) fail(item.externalId, `not storable: ${stored.error.issues[0]?.message}`)
    const media = youtubeAdapter.media(item.payload)
    if (!media) {
      fail(item.externalId, 'an image is at an address the site does not copy from')
      continue
    }
    for (const m of media)
      if (!youtubeMediaKind(m.url)) fail(item.externalId, `${m.role} at an unknown address`)
    const copies: MediaCopies = Object.fromEntries(
      media.map((m) => [
        m.key,
        { src: `/media/trail/youtube/check/${m.role}-720x1280.webp`, width: 720, height: 1280 },
      ])
    )
    const approved = { status: 'APPROVED' as const, locales: item.locales, entry, copies }
    const shown = publicEntry(approved, item.locales[0]!)
    if (!shown || !externalEntrySchema.safeParse(shown).success)
      fail(item.externalId, 'not public with every copy recorded')
    for (const m of media) {
      const { [m.key]: _, ...rest } = copies
      if (withCopies(entry, rest)) fail(item.externalId, `public without a copy of ${m.role}`)
    }
  }

  // ---- The API's own thumbnail addresses against the ones the adapter keeps
  interface RawVideo {
    id: string
    snippet?: { thumbnails?: Record<string, { url?: string }> }
    contentDetails?: { duration?: string }
    player?: { embedWidth?: string | number; embedHeight?: string | number }
  }
  const videos = asked
    .filter((a) => a.resource === 'videos' && a.status === 200)
    .flatMap((a) => (a.answer as { items?: RawVideo[] }).items ?? [])
  const byId = new Map(videos.map((v) => [v.id, v]))
  const renamed: string[] = []
  for (const item of result.items) {
    const thumbs = byId.get(item.externalId)?.snippet?.thumbnails ?? {}
    const urls = Object.values(thumbs).map((t) => t.url)
    if (!urls.includes(item.payload.thumbnail?.src))
      renamed.push(`${item.externalId}: ${urls.join(' ')}`)
  }

  // ---- The Shorts list: did it answer, is it newest first, where does the rule disagree
  const shortsAnswers = asked.filter((a) => a.playlist?.startsWith('UUSH'))
  const listed = shortsAnswers.flatMap((a) =>
    (
      (
        a.answer as {
          items?: { contentDetails?: { videoId?: string; videoPublishedAt?: string } }[]
        }
      ).items ?? []
    ).map((i) => i.contentDetails ?? {})
  )
  const times = listed
    .map((i) => Date.parse(i.videoPublishedAt ?? ''))
    .filter((t) => !Number.isNaN(t))
  const newestFirst = times.every((t, i) => i === 0 || t <= times[i - 1]!)
  const disagreements = result.items.flatMap((item: YouTubeIncoming) => {
    const video = byId.get(item.externalId)
    const seconds = durationSeconds(video?.contentDetails?.duration ?? '') ?? 0
    const width = Number(video?.player?.embedWidth) || undefined
    const height = Number(video?.player?.embedHeight) || undefined
    const rule = kindByRule(seconds, { width, height })
    return rule === item.payload.kind && !item.incomplete
      ? []
      : [
          `${item.externalId} ${item.payload.kind}${item.incomplete ? ' (by the rule)' : ''}, rule says ${rule}: ${seconds} s, player ${width ?? '?'}×${height ?? '?'}, “${item.payload.title}”`,
        ]
  })

  // ---- Report
  const count = <T>(list: T[], key: (value: T) => string) =>
    list.reduce<Record<string, number>>((acc, value) => {
      acc[key(value)] = (acc[key(value)] ?? 0) + 1
      return acc
    }, {})

  const report = {
    config,
    requests: asked.map(
      (a) =>
        `${a.resource}${a.playlist ? ` ${a.playlist.slice(0, 4)}…` : ''}${a.page ? ' (next page)' : ''}: ${a.status}`
    ),
    quota: result.quota,
    pages: result.pages,
    error: result.error && { ...result.error, message: scrub(result.error.message) },
    cursor: result.cursor,
    items: result.items.length,
    byKind: count(result.items, (i) => i.payload.kind),
    byTrail: count(result.items, (i) => i.locales.join('+')),
    byLanguage: count(result.items, (i) => i.lang ?? '(none)'),
    bySize: count(result.items, (i) => i.size),
    skipped: result.skipped,
    notes: result.notes,
    unreadable: result.unreadable,
    shortsList: {
      answers: shortsAnswers.map((a) => a.status),
      listed: listed.length,
      newestFirst,
    },
    kindDisagreements: disagreements,
    thumbnailsNotAsTheApiNamesThem: renamed,
    failedChecks: problems,
  }
  const text = scrub(JSON.stringify(report, null, 2))
  console.log(text)
  if (values.json) writeFileSync(values.json, `${text}\n`)
  if (problems.length > 0 || result.error) process.exit(1)
}

main(parsed.data).catch((error: unknown) => {
  console.error(String(error).split(key).join('[key]'))
  process.exit(1)
})
