import { afterEach, describe, expect, it, vi } from 'vitest'
import { acceptFixtureUpload, fixtureMediaBucket } from '@/lib/data/fixtures/media-bucket'
import { POST } from '../../admin/fixture-bucket/route'
import { GET } from './route'

/* The fixtures' stand-ins for S3 and the media CDN answer in `next dev` with fixtures only. */

const dev = vi.hoisted(() => ({ fixtures: false }))
vi.mock('@/lib/data/source', () => ({ isFixtureAdminAllowed: () => dev.fixtures }))
afterEach(() => {
  dev.fixtures = false
})

const PATH = '/media/trail/bluesky/2026/abc-rs-100x100.webp'
const get = (path: string) =>
  GET(new Request(`http://localhost${path}`), {
    params: Promise.resolve({ path: path.split('/').slice(2) }),
  })

async function upload() {
  const post = await fixtureMediaBucket.presign(PATH)
  const form = new FormData()
  for (const [name, value] of Object.entries(post.fields)) form.append(name, value)
  form.append('file', new Blob(['RIFF....WEBP']))
  return form
}

describe('fixture media routes', () => {
  it('serve what was uploaded, as the CDN would', async () => {
    dev.fixtures = true
    const response = await POST(
      new Request('http://localhost/admin/fixture-bucket', {
        method: 'POST',
        body: await upload(),
      })
    )
    expect(response.status).toBe(204)
    const file = await get(PATH)
    expect(file.status).toBe(200)
    expect(file.headers.get('content-type')).toBe('image/webp')
    expect(await file.text()).toBe('RIFF....WEBP')
    expect((await get('/media/trail/nothing.webp')).status).toBe(404)
  })

  it('answer nothing outside `next dev` with fixtures', async () => {
    dev.fixtures = true
    expect(await acceptFixtureUpload(await upload())).toBeNull()
    dev.fixtures = false
    expect((await get(PATH)).status).toBe(404)
    const response = await POST(
      new Request('http://localhost/admin/fixture-bucket', {
        method: 'POST',
        body: await upload(),
      })
    )
    expect(response.status).toBe(404)
  })
})
