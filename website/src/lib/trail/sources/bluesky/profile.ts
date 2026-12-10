import { z } from 'zod'
import { BLUESKY_API } from './pull'
import { DID_PATTERN } from './urls'

/*
 * Who a handle belongs to, asked of Bluesky's public API, so the owner can confirm the account is
 * theirs before the sync reads it by its DID. One request, with a timeout; the answer is checked.
 */

export interface BlueskyAccount {
  did: string
  handle: string
  /** The display name, or the handle when there is none. */
  name: string
}

export type AccountLookup = { ok: true; account: BlueskyAccount } | { ok: false; error: string }

const ANSWER_MAX = 100_000
const NAME_MAX = 200

const profileSchema = z.object({
  did: z.string().max(200),
  handle: z.string().min(1).max(253),
  displayName: z.string().optional().catch(undefined),
})

const failed = (error: string): AccountLookup => ({ ok: false, error })

/** Looks up an account by its handle (or DID) through `fetch`. Never throws. */
export async function lookUpAccount(
  actor: string,
  fetch: typeof globalThis.fetch,
  timeoutMs = 8_000
): Promise<AccountLookup> {
  const url = `${BLUESKY_API}/xrpc/app.bsky.actor.getProfile?${new URLSearchParams({ actor })}`
  let status: number
  let text: string
  try {
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })
    status = response.status
    text = await response.text()
  } catch (error) {
    const name = error instanceof Error ? error.name : ''
    return failed(
      name === 'TimeoutError' || name === 'AbortError'
        ? 'Bluesky did not answer in time. Try again.'
        : 'Bluesky could not be reached. Try again.'
    )
  }
  if (status === 400) return failed('Bluesky has no account with this handle.')
  if (status !== 200) return failed(`Bluesky could not look it up (HTTP ${status}). Try again.`)
  let answer: unknown
  try {
    answer = text.length <= ANSWER_MAX ? JSON.parse(text) : undefined
  } catch {
    answer = undefined
  }
  const profile = profileSchema.safeParse(answer)
  if (!profile.success) return failed('Bluesky’s answer could not be read. Try again.')
  const { did, handle, displayName } = profile.data
  if (!DID_PATTERN.test(did))
    return failed('This account is not a did:plc account; the sync only reads those.')
  const name = displayName?.trim().slice(0, NAME_MAX) || handle
  return { ok: true, account: { did, handle, name } }
}
