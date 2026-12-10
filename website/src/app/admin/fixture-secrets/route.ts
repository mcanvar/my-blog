import { isFixtureAdminAllowed } from '@/lib/data/source'

const answer = (status: number, body: string) =>
  new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' },
  })

/**
 * With fixtures (`next dev` only): takes the fixture sync function's YouTube key away
 * (`?youtube=unset`) or gives it back (`?youtube=set`), to see what the owner sees before he has
 * set the YOUTUBE_API_KEY secret.
 */
export async function POST(request: Request) {
  if (!isFixtureAdminAllowed()) return answer(404, 'Not found')
  const value = new URL(request.url).searchParams.get('youtube')
  if (value !== 'set' && value !== 'unset') return answer(400, 'Use ?youtube=set or ?youtube=unset')
  const [{ fixtureStore }, { FIXTURE_YOUTUBE_KEY }] = await Promise.all([
    import('@/lib/data/fixtures/store'),
    import('@/lib/data/fixtures/youtube-api'),
  ])
  fixtureStore().secrets.youtube = value === 'set' ? FIXTURE_YOUTUBE_KEY : null
  return answer(200, value === 'set' ? 'The YouTube key is set.' : 'The YouTube key is not set.')
}
