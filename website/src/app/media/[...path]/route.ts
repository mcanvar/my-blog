import { isFixtureAdminAllowed } from '@/lib/data/source'

const notFound = () =>
  new Response('Not found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })

/**
 * Media with fixtures (`next dev` only): what the admin uploaded to the in-memory bucket, served
 * the way the media CDN serves the real one. Everywhere else media comes from the CDN, and this
 * answers 404.
 */
export async function GET(_request: Request, { params }: RouteContext<'/media/[...path]'>) {
  if (!isFixtureAdminAllowed()) return notFound()
  const { path } = await params
  const { fixtureMediaObject } = await import('@/lib/data/fixtures/media-bucket')
  const object = fixtureMediaObject(`/media/${path.join('/')}`)
  if (!object) return notFound()
  return new Response(object.bytes, {
    headers: {
      'Content-Type': object.contentType,
      'Cache-Control': object.cacheControl,
    },
  })
}
