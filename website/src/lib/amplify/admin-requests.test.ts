import { cookies } from 'next/headers'
import { NextRequest } from 'next/server'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET as getSourceImage } from '@/app/admin/(panel)/timeline/source-image/route'
import proxy from '@/proxy'
import {
  ADMIN_EMAIL,
  ADMIN_SUB,
  APP_ORIGIN,
  APPSYNC_HOST,
  CLIENT_ID,
  cookieHeader,
  cookieJar,
  emptyGraphql,
  fakeBackend,
  IDENTITY_HOST,
  sessionCookies,
  USER_POOL_HOST,
  type FakeBackend,
  type TokenOptions,
} from '@/test/amplify-backend'
import { getAdminSession, requireAdmin } from '../auth/admin'
import { amplifyRepository } from '../data/admin/amplify-repository'
import type { AdminRepository } from '../data/admin/repository'
import { buildFixturePosts } from '../data/fixtures/posts'
import { buildFixtureTrail } from '../data/fixtures/trail'
import { adminMediaBucket } from '../media/s3'
import { defaultSettings } from '../site'
import { remoteMedia } from '../trail/copies'
import type { TrailItem } from '../trail/item'
import type { AdminComment } from '../types'

const env = vi.hoisted(() => {
  const before = process.env.AMPLIFY_APP_ORIGIN
  process.env.AMPLIFY_APP_ORIGIN = 'https://admin.example.test'
  return { before }
})
vi.mock('@/amplify_outputs.json', async () => {
  const { testOutputs, schemaModelIntrospection } = await import('@/test/amplify-backend')
  return { default: testOutputs(await schemaModelIntrospection()) }
})
vi.mock('next/headers', () => ({ cookies: vi.fn() }))

let backend: FakeBackend
let jar: ReturnType<typeof cookieJar>

function signIn(session: TokenOptions | null) {
  jar = cookieJar(session ? sessionCookies(session) : {})
  vi.mocked(cookies).mockImplementation(async () => jar as never)
}
const accessToken = () =>
  jar.get(`CognitoIdentityServiceProvider.${CLIENT_ID}.${ADMIN_SUB}.accessToken`)?.value

beforeEach(() => {
  backend = fakeBackend()
  signIn({})
})
afterEach(() => backend.restore())
afterAll(() => {
  process.env.AMPLIFY_APP_ORIGIN = env.before
})

describe('admin session from the cookies', () => {
  it('is the admin, read from the verified ID token alone', async () => {
    expect(await getAdminSession()).toEqual({ sub: ADMIN_SUB, email: ADMIN_EMAIL })
    expect(await requireAdmin()).toEqual({ sub: ADMIN_SUB, email: ADMIN_EMAIL })
    expect(backend.to(IDENTITY_HOST)).toEqual([])
  })

  it('is nobody without ADMINS, without a session, or with forged tokens', async () => {
    for (const session of [
      { groups: [] },
      { groups: ['EDITORS'] },
      null,
      { forge: ['id' as const] },
      { forge: ['access' as const] },
    ]) {
      signIn(session)
      expect(await getAdminSession(), JSON.stringify(session)).toBeNull()
      await expect(requireAdmin()).rejects.toThrow('NEXT_REDIRECT')
    }
    expect(backend.to(IDENTITY_HOST)).toEqual([])
  })

  it('refreshes an expired session, retrying a throttled refresh, and refuses a revoked one', async () => {
    signIn({ expiresIn: -60 })
    backend.throttle('GetTokensFromRefreshToken', 3)
    expect(await getAdminSession()).toEqual({ sub: ADMIN_SUB, email: ADMIN_EMAIL })
    expect(
      backend.to(USER_POOL_HOST).filter((op) => op === 'GetTokensFromRefreshToken')
    ).toHaveLength(4)
    signIn({ expiresIn: -60 })
    backend.refresh = 'revoked'
    expect(await getAdminSession()).toBeNull()
    expect(backend.to(IDENTITY_HOST)).toEqual([])
  })
})

/** A row as the API returns it: AWSJSON fields arrive as JSON text. */
function apiRow(item: TrailItem) {
  return {
    id: item.id,
    source: item.entry.source,
    externalId: item.id.split(':')[1],
    status: item.status,
    occurredAt: item.entry.occurredAt,
    url: item.entry.href,
    lang: item.entry.lang ?? null,
    size: item.entry.size,
    locales: item.locales,
    payload: JSON.stringify(item.entry.payload),
    captions: item.captions ? JSON.stringify(item.captions) : null,
    approvedAt: item.approvedAt,
    syncedAt: item.syncedAt,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  }
}

describe('admin data through AppSync', () => {
  const post = buildFixturePosts()[0]!
  const { id: _id, createdAt: _created, updatedAt: _updated, ...postWrite } = post
  const item = buildFixtureTrail(defaultSettings).find((i) => i.status === 'PENDING')!
  const comment: AdminComment = {
    id: 'comment-1',
    postId: post.id,
    parentId: null,
    authorName: 'Reader',
    body: 'Hello',
    createdAt: '2026-10-27T10:00:00.000Z',
    isAuthorReply: false,
    status: 'PENDING',
    recaptchaScore: 0.9,
    postSlug: post.slug,
    postLocale: post.locale,
    postTitle: post.title,
  }

  /** Every method, so a new one cannot skip this test (the type asks for all of them). */
  const calls: Record<keyof AdminRepository, (repo: AdminRepository) => Promise<unknown>> = {
    listPosts: (repo) => repo.listPosts(),
    getPost: (repo) => repo.getPost(post.id),
    findPostsBySlug: (repo) => repo.findPostsBySlug(post.locale, post.slug),
    createPost: (repo) => repo.createPost(postWrite),
    updatePost: (repo) => repo.updatePost(post.id, postWrite),
    deletePost: (repo) => repo.deletePost(post.id),
    listRevisions: (repo) => repo.listRevisions(post.id),
    getRevision: (repo) => repo.getRevision('revision-1'),
    createRevision: (repo) => repo.createRevision(post, 'note'),
    listComments: (repo) => repo.listComments('PENDING'),
    countComments: (repo) => repo.countComments('PENDING'),
    getComment: (repo) => repo.getComment(comment.id),
    updateComment: (repo) => repo.updateComment(comment.id, { status: 'APPROVED' }, null),
    deleteComment: (repo) => repo.deleteComment(comment.id),
    createAuthorReply: (repo) =>
      repo.createAuthorReply({ parent: comment, body: 'Thanks', authorName: 'Author' }),
    listTrailItems: (repo) => repo.listTrailItems('PENDING'),
    countTrailItems: (repo) => repo.countTrailItems('PENDING'),
    getTrailItem: (repo) => repo.getTrailItem(item.id),
    updateTrailItem: (repo) => repo.updateTrailItem(item.id, { status: 'HIDDEN' }),
    deleteTrailItem: (repo) => repo.deleteTrailItem(item.id),
    getSourceState: (repo) => repo.getSourceState('bluesky'),
    saveSourceSettings: (repo) =>
      repo.saveSourceSettings('bluesky', {
        enabled: true,
        settings: {
          did: 'did:plc:testownertestownertest22',
          handle: 'owner.example.com',
          name: 'Owner Person',
          cutoff: '2025-08-04T12:00:00.000Z',
          defaultLang: 'tr',
        },
      }),
    syncSource: (repo) => repo.syncSource('bluesky'),
    lookUpYouTubeChannel: (repo) => repo.lookUpYouTubeChannel('@owner'),
    getSettings: (repo) => repo.getSettings(),
    saveSettings: (repo) => repo.saveSettings(defaultSettings),
  }

  for (const [method, call] of Object.entries(calls)) {
    it(`${method} sends the access token to AppSync and asks Cognito Identity for nothing`, async () => {
      backend.graphql = (field, variables) =>
        field === 'getExternalItem' ? apiRow(item) : emptyGraphql(field, variables)
      await call(amplifyRepository)
      const appsync = backend.requests.filter((r) => r.host === APPSYNC_HOST)
      expect(appsync.length).toBeGreaterThan(0)
      expect(appsync.every((r) => r.authorization === accessToken())).toBe(true)
      expect(backend.to(IDENTITY_HOST)).toEqual([])
    })
  }

  it('one view of /admin/timeline asks Cognito for nothing while the tokens are valid', async () => {
    const request = new NextRequest(`${APP_ORIGIN}/admin/timeline`, {
      headers: { cookie: cookieHeader(Object.fromEntries(jar.values)) },
    })
    // The proxy, then one render: the session (cached per render), the panel layout's counts,
    // the page's list and its four counts.
    await proxy(request)
    await getAdminSession()
    await Promise.all([
      amplifyRepository.countComments('PENDING'),
      amplifyRepository.countTrailItems('PENDING'),
      amplifyRepository.listTrailItems('PENDING'),
      ...(['PENDING', 'APPROVED', 'HIDDEN', 'GONE'] as const).map((status) =>
        amplifyRepository.countTrailItems(status)
      ),
    ])
    expect(backend.to(APPSYNC_HOST)).toHaveLength(7)
    expect(backend.to(IDENTITY_HOST)).toEqual([])
    // The JWKS is downloaded once per server process, not per view.
    expect(backend.to(USER_POOL_HOST).filter((op) => op !== 'jwks')).toEqual([])
  })
})

describe('the source-image route', () => {
  it('reads the item through AppSync and fetches its image, asking Cognito Identity for nothing', async () => {
    const item = buildFixtureTrail(defaultSettings).find((i) => i.id === 'bluesky:3m7eremoteim2')!
    const image = remoteMedia(item.entry).media.find((m) => m.role === 'image')!
    backend.graphql = (field, variables) =>
      field === 'getExternalItem' ? apiRow(item) : emptyGraphql(field, variables)
    const toBackend = globalThis.fetch
    const bluesky: string[] = []
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input)
      if (!url.startsWith('https://cdn.bsky.app/')) return toBackend(input, init)
      bluesky.push(url)
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]), {
        headers: { 'content-type': 'image/jpeg' },
      })
    })
    const query = new URLSearchParams({ item: item.id, key: image.key })
    const response = await getSourceImage(
      new NextRequest(`${APP_ORIGIN}/admin/timeline/source-image?${query}`, {
        headers: { cookie: cookieHeader(Object.fromEntries(jar.values)) },
      })
    )
    expect(response.status).toBe(200)
    expect(bluesky).toEqual([image.url])
    expect(backend.to(APPSYNC_HOST)).toEqual(['getExternalItem'])
    expect(backend.to(IDENTITY_HOST)).toEqual([])
  })
})

describe('admin media bucket', () => {
  it('signs with the admin’s own identity pool credentials, retrying when throttled', async () => {
    const { client, bucket } = await adminMediaBucket()
    expect(bucket).toBe('test-media-bucket')
    expect(await client.config.credentials()).toMatchObject({
      accessKeyId: 'ASIATESTACCESSKEY',
      sessionToken: 'test-session-token',
    })
    expect(backend.to(IDENTITY_HOST)).toEqual(['GetId', 'GetCredentialsForIdentity'])

    backend.requests.length = 0
    // Amplify tries each request three times itself; the fourth throttle reaches the retry.
    backend.throttle('GetCredentialsForIdentity', 3)
    const retried = await adminMediaBucket()
    expect(await retried.client.config.credentials()).toMatchObject({
      accessKeyId: 'ASIATESTACCESSKEY',
    })
    expect(backend.to(IDENTITY_HOST)).toEqual([
      'GetId',
      ...Array(4).fill('GetCredentialsForIdentity'),
    ])
  })

  it('gives up after a bounded number of throttled tries', async () => {
    backend.throttle('GetCredentialsForIdentity', Infinity)
    await expect(adminMediaBucket()).rejects.toMatchObject({ name: 'TooManyRequestsException' })
    expect(
      backend.to(IDENTITY_HOST).filter((op) => op === 'GetCredentialsForIdentity')
    ).toHaveLength(12)
  }, 20_000)
})
