import { NextRequest, type NextResponse } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import proxy from './proxy'
import {
  APP_ORIGIN,
  cookieHeader,
  fakeBackend,
  IDENTITY_HOST,
  sessionCookies,
  USER_POOL_HOST,
  type FakeBackend,
  type TokenOptions,
} from './test/amplify-backend'

const env = vi.hoisted(() => {
  const before = process.env.AMPLIFY_APP_ORIGIN
  process.env.AMPLIFY_APP_ORIGIN = 'https://admin.example.test'
  return { before }
})
vi.mock('@/amplify_outputs.json', async () => ({
  default: (await import('./test/amplify-backend')).testOutputs(),
}))

let backend: FakeBackend
beforeEach(() => {
  backend = fakeBackend()
})
afterEach(() => backend.restore())
afterAll(() => {
  process.env.AMPLIFY_APP_ORIGIN = env.before
})

function visit(
  session?: TokenOptions | null,
  init: ConstructorParameters<typeof NextRequest>[1] = {}
) {
  const headers = new Headers(init.headers)
  if (session !== null) headers.set('cookie', cookieHeader(sessionCookies(session)))
  return proxy(new NextRequest(`${APP_ORIGIN}/admin/timeline`, { ...init, headers }))
}

const admitted = (response: NextResponse) => response.headers.get('x-middleware-next') === '1'
const toLogin = (response: NextResponse) =>
  response.status === 307 && response.headers.get('location') === `${APP_ORIGIN}/admin/login`

describe('admin guard with an Amplify backend', () => {
  it('lets an admin in, reading only the verified tokens', async () => {
    expect(admitted(await visit({}))).toBe(true)
    expect(backend.to(IDENTITY_HOST)).toEqual([])
    expect(backend.to(USER_POOL_HOST).filter((operation) => operation !== 'jwks')).toEqual([])
  })

  it('refuses a signed-in user outside ADMINS', async () => {
    expect(toLogin(await visit({ groups: [] }))).toBe(true)
    expect(toLogin(await visit({ groups: ['EDITORS'] }))).toBe(true)
    expect(backend.to(IDENTITY_HOST)).toEqual([])
  })

  it('refuses a request without a session', async () => {
    expect(toLogin(await visit(null))).toBe(true)
    expect(backend.to(IDENTITY_HOST)).toEqual([])
  })

  it('refuses tokens the user pool did not sign', async () => {
    for (const forge of [['id'], ['access'], ['id', 'access']] as const) {
      expect(toLogin(await visit({ forge: [...forge] })), forge.join()).toBe(true)
    }
    expect(backend.to(IDENTITY_HOST)).toEqual([])
  })

  it('refreshes an expired session and hands the new tokens back', async () => {
    const response = await visit({ expiresIn: -60 })
    expect(admitted(response)).toBe(true)
    expect(backend.to(USER_POOL_HOST)).toContain('GetTokensFromRefreshToken')
    expect(response.headers.get('set-cookie')).toMatch(/\.accessToken=ey/)
    expect(backend.to(IDENTITY_HOST)).toEqual([])
  })

  it('refuses an expired session that cannot be refreshed, or refreshes into a non-admin', async () => {
    backend.refresh = 'revoked'
    expect(toLogin(await visit({ expiresIn: -60 }))).toBe(true)
    backend.refresh = { groups: [] }
    expect(toLogin(await visit({ expiresIn: -60 }))).toBe(true)
    expect(backend.to(IDENTITY_HOST)).toEqual([])
  })

  it('retries a throttled refresh before deciding', async () => {
    // Amplify tries each request three times itself; the fourth throttle reaches the guard.
    backend.throttle('GetTokensFromRefreshToken', 3)
    expect(admitted(await visit({ expiresIn: -60 }))).toBe(true)
    expect(
      backend.to(USER_POOL_HOST).filter((op) => op === 'GetTokensFromRefreshToken')
    ).toHaveLength(4)
    expect(backend.to(IDENTITY_HOST)).toEqual([])
  })

  it('refuses when the refresh stays throttled, after a bounded number of tries', async () => {
    backend.throttle('GetTokensFromRefreshToken', Infinity)
    expect(toLogin(await visit({ expiresIn: -60 }))).toBe(true)
    expect(
      backend.to(USER_POOL_HOST).filter((op) => op === 'GetTokensFromRefreshToken')
    ).toHaveLength(12)
  }, 20_000)

  it('answers a refused Server Action with a client-side redirect to the sign-in page', async () => {
    const action = {
      method: 'POST',
      headers: { 'next-action': 'abc123', accept: 'text/x-component' },
    }
    const response = await visit(null, action)
    expect(response.status).toBe(401)
    expect(response.headers.get('x-action-redirect')).toBe('/admin/login;push')
    expect(response.headers.get('location')).toBeNull()
    expect(response.headers.get('x-middleware-next')).toBeNull()
    expect(await response.text()).toMatch(/signed out/i)
    expect(admitted(await visit({}, action))).toBe(true)
  })
})
