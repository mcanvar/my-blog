import { answerError, YOUTUBE_API } from './pull'
import { CHANNEL_ID_PATTERN } from './urls'
import { firstChannel, readPage } from './videos'

/*
 * Which channel the owner means, so the sources page can show its name before he saves it. The
 * lookup needs the API key, so it runs where the key is: in the sync function, which the admin
 * asks through its API. One `channels.list` request: one quota unit.
 */

/** A channel as the owner confirms it: its id (what the sync reads), its handle and its name. */
export interface YouTubeChannel {
  channelId: string
  handle: string
  name: string
}

export type ChannelLookup =
  | { ok: true; channel: YouTubeChannel }
  | { ok: false; reason: 'input' | 'no-key' | 'not-found' | 'failed'; error: string }

/** What the owner sees while the sync function has no key. */
export const NO_KEY =
  'The site has no YouTube API key yet. Add one as the secret YOUTUBE_API_KEY in the Amplify console (Hosting → Secrets), then try again in a minute or two.'

/** What the owner sees for something that is not a channel's address, handle or id. */
export const CHANNEL_INPUT = 'Enter the channel’s address, its handle (@name) or its id (UC…).'
const NOT_FOUND = 'YouTube has no channel at this address.'
const LOOKUP_TIMEOUT_MS = 8_000

/** A handle as YouTube allows them: 3 to 30 letters, digits, periods, hyphens and underscores. */
const HANDLE = /^[\p{L}\p{M}\p{N}._-]{3,30}$/u
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com'])

export type ChannelQuery = { id: string } | { handle: string }

/**
 * What the owner typed, as YouTube can be asked for it: a channel id, a handle with or without
 * its @, or the channel's address on YouTube (`/@handle` or `/channel/UC…`, with or without the
 * scheme, and any tab after it). Null for anything else.
 */
export function readChannelQuery(text: unknown): ChannelQuery | null {
  if (typeof text !== 'string') return null
  const value = text.trim()
  if (!value || value.length > 300) return null
  if (CHANNEL_ID_PATTERN.test(value)) return { id: value }
  if (/^(?:https?:\/\/)?(?:[a-z]+\.)?youtube\.com\//i.test(value)) {
    let url: URL
    try {
      url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
    } catch {
      return null
    }
    if (!HOSTS.has(url.hostname)) return null
    const [first, second] = url.pathname.split('/').filter(Boolean)
    if (first === 'channel' && second && CHANNEL_ID_PATTERN.test(second)) return { id: second }
    if (first?.startsWith('@')) return handleQuery(first.slice(1), true)
    return null
  }
  return handleQuery(value.replace(/^@/, ''), false)
}

function handleQuery(raw: string, encoded: boolean): ChannelQuery | null {
  let handle = raw
  if (encoded) {
    try {
      handle = decodeURIComponent(raw)
    } catch {
      return null
    }
  }
  return HANDLE.test(handle) ? { handle } : null
}

export interface ChannelLookupContext {
  /** What the owner typed. */
  query: unknown
  fetch: typeof fetch
  /** The API key, from the environment of the function; never part of an answer. */
  secret: string | null | undefined
  timeoutMs?: number
}

/**
 * The channel the owner means, by asking YouTube; or why not, in words he can act on. Nothing is
 * asked without a key or for anything that is not a channel's id, handle or address.
 */
export async function lookUpChannel({
  query,
  fetch,
  secret,
  timeoutMs = LOOKUP_TIMEOUT_MS,
}: ChannelLookupContext): Promise<ChannelLookup> {
  const asked = readChannelQuery(query)
  if (!asked) return { ok: false, reason: 'input', error: CHANNEL_INPUT }
  const key = secret ?? ''
  if (!key) return { ok: false, reason: 'no-key', error: NO_KEY }
  const params = new URLSearchParams({
    part: 'snippet,contentDetails',
    ...('id' in asked ? { id: asked.id } : { forHandle: `@${asked.handle}` }),
    maxResults: '1',
  })
  let status: number
  let answer: unknown
  try {
    const response = await fetch(`${YOUTUBE_API}/channels?${params}`, {
      headers: { accept: 'application/json', 'x-goog-api-key': key },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })
    status = response.status
    try {
      answer = JSON.parse(await response.text())
    } catch {
      answer = undefined
    }
  } catch (error) {
    const timedOut = error instanceof Error && /^(?:TimeoutError|AbortError)$/.test(error.name)
    return {
      ok: false,
      reason: 'failed',
      error: timedOut
        ? 'YouTube did not answer in time. Try again.'
        : 'YouTube could not be reached. Try again.',
    }
  }
  if (status !== 200) {
    const failure = answerError(status, answer, 'channel', key)
    if (failure.kind === 'channel-not-found')
      return { ok: false, reason: 'not-found', error: NOT_FOUND }
    return { ok: false, reason: 'failed', error: failure.message }
  }
  if (!readPage(answer)) {
    return {
      ok: false,
      reason: 'failed',
      error: 'YouTube’s answer was not what the API documents. Try again.',
    }
  }
  const channel = firstChannel(answer)
  if (!channel || ('id' in asked && channel.id !== asked.id))
    return { ok: false, reason: 'not-found', error: NOT_FOUND }
  return {
    ok: true,
    channel: { channelId: channel.id, handle: channel.author.handle, name: channel.author.name },
  }
}
