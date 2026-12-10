import { NextResponse, type NextRequest } from 'next/server'
import { getTrailPage } from '@/lib/data/public'
import { TRAIL_API_CACHE_CONTROL } from '@/lib/data/trail-freshness'
import { LOCALES, type Locale } from '@/lib/types'

/** Next page of the homepage trail (infinite horizontal loading). */
export async function GET(request: NextRequest) {
  const locale = request.nextUrl.searchParams.get('locale') as Locale | null
  const page = Number(request.nextUrl.searchParams.get('page') ?? '1')
  if (!locale || !LOCALES.includes(locale) || !Number.isInteger(page) || page < 1 || page > 1000) {
    return NextResponse.json({ error: 'bad request' }, { status: 400 })
  }
  const current = await getTrailPage(locale, page)
  return NextResponse.json(
    { items: current.items, page, totalPages: current.totalPages },
    {
      headers: {
        'Cache-Control': TRAIL_API_CACHE_CONTROL,
        'X-Robots-Tag': 'noindex',
      },
    }
  )
}
