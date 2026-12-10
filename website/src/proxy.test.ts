import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { NextRequest } from 'next/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import proxy, { config } from './proxy'

const admin = vi.hoisted(() => ({ signedIn: false }))
vi.mock('./lib/data/source', async (original) => ({
  ...(await original<typeof import('./lib/data/source')>()),
  isFixtureAdminAllowed: () => admin.signedIn,
}))
afterEach(() => {
  admin.signedIn = false
})

const matches = (url: string) => unstable_doesMiddlewareMatch({ config, url })

describe('proxy matcher', () => {
  it('guards every admin path, whatever it ends with', () => {
    for (const url of ['/admin', '/admin/posts', '/admin/posts/x.png', '/admin/app.js']) {
      expect(matches(url), url).toBe(true)
    }
  })

  it('handles pages, feeds and Markdown copies', () => {
    for (const url of ['/', '/en/some-post', '/feed.xml', '/some-post.md', '/robots.txt']) {
      expect(matches(url), url).toBe(true)
    }
  })

  it('handles post slugs that start with "api"', () => {
    expect(matches('/api-gateway-notes')).toBe(true)
  })

  it('leaves API routes, Next internals and static files alone', () => {
    for (const url of ['/api/search', '/api', '/_next/static/x.js', '/favicon.ico', '/x.png']) {
      expect(matches(url), url).toBe(false)
    }
  })
})

describe('proxy', () => {
  it('answers paths the locale rewrite would break with 404 instead of 500', async () => {
    for (const path of ['/%25E0%25A4%25A', '/en/%25E0%25A4%25A', '/etiket/%25ZZ']) {
      const response = await proxy(new NextRequest(`http://localhost${path}`))
      expect(response.status, path).toBe(404)
    }
  })

  it('still rewrites ordinary paths to their locale', async () => {
    const response = await proxy(new NextRequest('http://localhost/some-post'))
    expect(response.headers.get('x-middleware-rewrite')).toBe('http://localhost/tr/some-post')
  })

  it('has admin pages load images from elsewhere without cookies', async () => {
    const response = await proxy(new NextRequest('http://localhost/admin/login'))
    expect(response.headers.get('Cross-Origin-Embedder-Policy')).toBe('credentialless')
  })

  it('sends a request for a source image without an admin session to the sign-in page', async () => {
    const response = await proxy(
      new NextRequest('http://localhost/admin/timeline/source-image?item=bluesky:x&key=y')
    )
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe('http://localhost/admin/login')
    // So does an upload to the fixtures' bucket: it only exists in `next dev` with fixtures.
    const upload = await proxy(
      new NextRequest('http://localhost/admin/fixture-bucket', { method: 'POST' })
    )
    expect(upload.status).toBe(307)
  })

  it('gives source images a policy under which nothing runs', async () => {
    admin.signedIn = true
    const response = await proxy(new NextRequest('http://localhost/admin/timeline/source-image'))
    expect(response.headers.get('Content-Security-Policy')).toBe("default-src 'none'; sandbox")
    const page = await proxy(new NextRequest('http://localhost/admin/timeline'))
    expect(page.headers.get('Content-Security-Policy')).toMatch(/script-src 'self' 'nonce-/)
  })

  it('leaves public pages to their own policy', async () => {
    for (const path of ['/', '/en', '/some-post']) {
      const response = await proxy(new NextRequest(`http://localhost${path}`))
      expect(response.headers.get('Content-Security-Policy'), path).toBeNull()
      expect(response.headers.get('Cross-Origin-Embedder-Policy'), path).toBeNull()
    }
  })
})
