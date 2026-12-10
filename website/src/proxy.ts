import createIntlMiddleware from 'next-intl/middleware'
import { NextResponse, type NextRequest } from 'next/server'
import { routing } from './i18n/routing'
import { amplifyOutputs } from './lib/amplify/outputs'
import { runWithAmplifyServerContext } from './lib/amplify/runner'
import { readAdminSession } from './lib/auth/session'
import { getDataSource, isFixtureAdminAllowed } from './lib/data/source'
import { isIndexable, PRODUCTION_HOST, siteUrl } from './lib/site'

const handleI18n = createIntlMiddleware(routing)

/** Files served from the app root that must not get a locale prefix. */
const ROOT_FILES = new Set([
  '/sitemap.xml',
  '/robots.txt',
  '/llms.txt',
  '/llms-full.txt',
  '/manifest.webmanifest',
  '/apple-icon',
])

const MARKDOWN_PATH = /^(?:\/(en))?\/([^/]+)\.md$/

/**
 * Amplify's default domain for the production branch. It redirects to the custom domain, but only
 * when NEXT_PUBLIC_SITE_URL is set explicitly: an unconfigured fork never sends its visitors to the
 * default site URL.
 */
const PRODUCTION_DEFAULT_DOMAIN = /^main\.[a-z0-9]+\.amplifyapp\.com$/
const redirectDefaultDomain = isIndexable && Boolean(process.env.NEXT_PUBLIC_SITE_URL)

// The admin talks to its own server only, plus S3 for presigned media uploads.
const mediaUploadOrigins = (() => {
  const bucket = amplifyOutputs.storage?.bucket_name
  const region = amplifyOutputs.storage?.aws_region
  return bucket && region
    ? [`https://${bucket}.s3.${region}.amazonaws.com`, `https://${bucket}.s3.amazonaws.com`]
    : []
})()

/** Admin answers that are images, never pages (the source of a copy): nothing in them may run. */
const INERT_ADMIN_PATHS = new Set(['/admin/timeline/source-image'])
const INERT_CSP = "default-src 'none'; sandbox"

function adminCsp(nonce: string): string {
  const isDev = process.env.NODE_ENV === 'development'
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    ["connect-src 'self'", ...mediaUploadOrigins].join(' '),
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; ')
}

/**
 * next-intl decodes the path once more when it rewrites to /<locale>/…, so `/%25E0…` turns into an
 * invalid escape that the router cannot decode (a 500). No page URL here needs that.
 */
function survivesLocaleRewrite(pathname: string): boolean {
  try {
    decodeURIComponent(decodeURIComponent(pathname))
    return true
  } catch {
    return false
  }
}

async function isAdmin(request: NextRequest, response: NextResponse): Promise<boolean> {
  if (isFixtureAdminAllowed()) return true
  if (getDataSource() !== 'amplify') return false
  // Reads the HttpOnly session cookies; refreshed tokens are written back on `response`.
  return runWithAmplifyServerContext({
    nextServerContext: { request, response },
    operation: async (contextSpec) => (await readAdminSession(contextSpec)) !== null,
  })
}

/**
 * A Server Action posted from an admin page after the session ended. The browser would follow a
 * redirect with the POST to /admin/login, which does not have the action, and the client would
 * get an empty answer. Next.js answers `redirect()` in an action with this header instead; without
 * a Flight body the client router then loads the sign-in page in full.
 */
function signedOutAction(): NextResponse {
  return new NextResponse('You are signed out. Sign in again.', {
    status: 401,
    headers: {
      'Content-Type': 'text/plain',
      'Cache-Control': 'private, no-store',
      'x-action-redirect': '/admin/login;push',
    },
  })
}

async function handleAdmin(request: NextRequest): Promise<NextResponse> {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  const csp = INERT_ADMIN_PATHS.has(request.nextUrl.pathname) ? INERT_CSP : adminCsp(nonce)
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set('Content-Security-Policy', csp)

  const response = NextResponse.next({ request: { headers: requestHeaders } })
  response.headers.set('Content-Security-Policy', csp)
  // Images from elsewhere (Bluesky's, in previews) load without cookies.
  response.headers.set('Cross-Origin-Embedder-Policy', 'credentialless')
  response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  response.headers.set('Cache-Control', 'private, no-store')

  const isLogin = request.nextUrl.pathname === '/admin/login'
  if (!isLogin && !(await isAdmin(request, response))) {
    if (request.method === 'POST' && request.headers.has('next-action')) return signedOutAction()
    return NextResponse.redirect(new URL('/admin/login', request.url))
  }
  return response
}

export default async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  const host = request.headers.get('host')?.split(':')[0] ?? ''
  if (redirectDefaultDomain && PRODUCTION_DEFAULT_DOMAIN.test(host)) {
    return NextResponse.redirect(new URL(`${pathname}${request.nextUrl.search}`, siteUrl), 308)
  }

  if (pathname === '/admin' || pathname.startsWith('/admin/')) return handleAdmin(request)
  if (ROOT_FILES.has(pathname)) return NextResponse.next()

  const indexNowKey = process.env.INDEXNOW_KEY
  if (indexNowKey && pathname === `/${indexNowKey}.txt`) {
    return new NextResponse(indexNowKey, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      },
    })
  }

  const markdown = MARKDOWN_PATH.exec(pathname)
  if (markdown) {
    const locale = markdown[1] ?? 'tr'
    return NextResponse.rewrite(new URL(`/api/md/${locale}/${markdown[2]}`, request.url))
  }

  if (!survivesLocaleRewrite(pathname)) {
    return new NextResponse('Not found', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }

  const response = handleI18n(request)
  if (host !== PRODUCTION_HOST) response.headers.set('X-Robots-Tag', 'noindex')
  return response
}

export const config = {
  matcher: [
    // Everything except Next internals, API routes and static assets. .xml/.txt/.md/.json pass through
    // so /feed.xml, /feed.json and /<slug>.md get their locale. Post slugs may start with "api".
    '/((?!api(?:/|$)|_next|_vercel|.*\\.(?:png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|css|js|map)$).*)',
    // Admin paths always go through the guard, whatever they end with.
    '/admin/:path*',
  ],
}
