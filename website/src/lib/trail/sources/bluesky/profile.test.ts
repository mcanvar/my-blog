import { describe, expect, it, vi } from 'vitest'
import { OWNER, profile } from '../../../../test/bluesky'
import { lookUpAccount } from './profile'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function api(reply: Response | Error) {
  const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    if (reply instanceof Error) throw reply
    return reply
  })
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls: fetch.mock.calls }
}

describe('looking up a Bluesky account', () => {
  it('asks the public API once, with a timeout and no redirects, and names the account', async () => {
    const { fetch, calls } = api(json(profile(OWNER)))
    expect(await lookUpAccount('owner.example.com', fetch)).toEqual({
      ok: true,
      account: { did: OWNER, handle: 'owner.example.com', name: 'Owner Person' },
    })
    expect(calls).toHaveLength(1)
    const [url, init] = calls[0]!
    expect(String(url)).toBe(
      'https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=owner.example.com'
    )
    expect(init).toMatchObject({ redirect: 'error', signal: expect.any(AbortSignal) })
  })

  it('names an account without a display name by its handle', async () => {
    const { fetch } = api(json(profile(OWNER, { displayName: '  ' })))
    const result = await lookUpAccount(OWNER, fetch)
    expect(result.ok && result.account.name).toBe('owner.example.com')
  })

  for (const [what, reply, error] of [
    [
      'an unknown handle',
      json({ error: 'InvalidRequest', message: 'Profile not found' }, 400),
      'Bluesky has no account with this handle.',
    ],
    ['a server error', json({}, 502), 'Bluesky could not look it up (HTTP 502). Try again.'],
    [
      'no answer in time',
      Object.assign(new Error('x'), { name: 'TimeoutError' }),
      'Bluesky did not answer in time. Try again.',
    ],
    ['no network', new TypeError('fetch failed'), 'Bluesky could not be reached. Try again.'],
    [
      'an answer that is not a profile',
      new Response('<html>'),
      'Bluesky’s answer could not be read. Try again.',
    ],
    [
      'an account that is not did:plc',
      json(profile(OWNER, { did: 'did:web:example.com' })),
      'This account is not a did:plc account; the sync only reads those.',
    ],
  ] as const) {
    it(`says so for ${what}`, async () => {
      expect(await lookUpAccount('owner.example.com', api(reply).fetch)).toEqual({
        ok: false,
        error,
      })
    })
  }
})
