import { isFixtureAdminAllowed } from '@/lib/data/source'

const answer = (status: number, body: string | null = null) =>
  new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' },
  })

/** Where presigned uploads go with fixtures (`next dev` only): the stand-in for S3's POST. */
export async function POST(request: Request) {
  if (!isFixtureAdminAllowed()) return answer(404, 'Not found')
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return answer(400, 'MalformedPOSTRequest')
  }
  const { acceptFixtureUpload } = await import('@/lib/data/fixtures/media-bucket')
  const problem = await acceptFixtureUpload(form)
  return problem ? answer(403, problem) : answer(204)
}
