#!/usr/bin/env node
/**
 * Measures, as a visitor, how long a trail goes on serving an item after a change in the inbox.
 * Start it right after pressing Hide (or Approve). Every few seconds it asks for every page of the
 * trail and of the trail API, the way a browser does (through the CDN, no cache busting), and
 * reports the last time any answer still disagreed with the change.
 *
 *   node scripts/watch-trail-item.mjs <item id> <tr|en> <gone|shown> [site] [seconds]
 *   node scripts/watch-trail-item.mjs bluesky:3m6exampleid en gone https://mcanvar.dev
 *
 * Exits 1 when an answer disagreed more than 60 seconds after the start.
 */

const [id, locale, expect, site = 'https://mcanvar.dev', seconds = '90'] = process.argv.slice(2)
if (!id || !['tr', 'en'].includes(locale) || !['gone', 'shown'].includes(expect)) {
  console.error(
    'Usage: node scripts/watch-trail-item.mjs <item id> <tr|en> <gone|shown> [site] [seconds]'
  )
  process.exit(2)
}
const BOUND = 60
const pagePath = (n) =>
  n === 1 ? (locale === 'tr' ? '/' : '/en') : locale === 'tr' ? `/sayfa/${n}` : `/en/page/${n}`

async function get(path) {
  const response = await fetch(new URL(path, site), { headers: { 'User-Agent': 'trail-watch' } })
  const body = await response.text()
  const via = [
    response.headers.get('x-cache'),
    response.headers.get('age') && `age ${response.headers.get('age')}`,
  ]
  return { status: response.status, body, via: via.filter(Boolean).join(', ') }
}

/** Every answer that carries the item, after one sweep of the API and of the pages. */
async function sweep() {
  const carrying = []
  let totalPages = 1
  for (let n = 1; n <= totalPages; n++) {
    const api = await get(`/api/trail?locale=${locale}&page=${n}`)
    if (api.status !== 200) console.warn(`  api page ${n} answered ${api.status}`)
    const data = api.status === 200 ? JSON.parse(api.body) : { items: [], totalPages }
    totalPages = data.totalPages
    if (data.items.some((item) => item.id === id))
      carrying.push(`api page ${n} (${api.via || 'origin'})`)
  }
  const pages = await Promise.all(
    Array.from({ length: totalPages }, (_, i) => get(pagePath(i + 1)))
  )
  pages.forEach((page, i) => {
    if (page.body.includes(id)) carrying.push(`${pagePath(i + 1)} (${page.via || 'origin'})`)
  })
  return carrying
}

const started = Date.now()
let lastWrong = null
while (Date.now() - started < Number(seconds) * 1000) {
  const at = (Date.now() - started) / 1000
  const carrying = await sweep()
  const wrong = expect === 'gone' ? carrying : carrying.length === 0 ? ['no answer shows it'] : []
  if (wrong.length > 0) lastWrong = at
  console.log(
    `+${at.toFixed(1).padStart(5)} s  ${wrong.length ? `still ${expect === 'gone' ? 'shown' : 'missing'}: ${wrong.join('; ')}` : 'ok'}`
  )
  await new Promise((resolve) => setTimeout(resolve, 3000))
}
if (lastWrong === null) console.log(`\n✔ ${expect} in every answer from the first sweep on`)
else console.log(`\nLast answer that was not ${expect}: +${lastWrong.toFixed(1)} s after the start`)
process.exit(lastWrong !== null && lastWrong > BOUND ? 1 : 0)
