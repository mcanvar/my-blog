/**
 * How long a response with this `Cache-Control` may be served from a cache without asking the
 * server, in seconds: fresh, plus stale while it revalidates. `undefined` when the header states no
 * lifetime (the cache would pick one). `staleOnError` is how long a CDN may go on serving it when
 * the server fails: CloudFront does so for any response it keeps, unless `stale-if-error=0`.
 */
export function cacheLifetimes(header: string | null | undefined) {
  const directives = new Map<string, number | undefined>()
  for (const part of (header ?? '').toLowerCase().split(',')) {
    const [name, value] = part.trim().split('=')
    if (name) directives.set(name, value === undefined ? undefined : Number(value))
  }
  const has = (name: string) => directives.has(name)
  const seconds = (name: string) => directives.get(name)
  const swr = seconds('stale-while-revalidate') ?? 0
  const never = has('no-store') || has('no-cache')

  const browserFresh = seconds('max-age')
  const sharedFresh = seconds('s-maxage') ?? browserFresh
  const shared =
    never || has('private') ? 0 : sharedFresh === undefined ? undefined : sharedFresh + swr
  const browser = never ? 0 : browserFresh === undefined ? undefined : browserFresh + swr
  const staleOnError = shared === 0 ? 0 : (seconds('stale-if-error') ?? Infinity)
  return { shared, browser, staleOnError }
}
