/**
 * How long, in seconds, each cache between the table and a visitor may keep a trail's external
 * entries. Hiding an item in the inbox is a change in the table only (Amplify Hosting has no
 * on-demand revalidation, and each server instance has its own memory), so these lifetimes, plus
 * one load and one render, are how long a visitor can still be served it. The trail pages are
 * built on each request and kept by no cache, so they add nothing.
 */
export const TRAIL_FRESHNESS = {
  /** The entries in each server process's memory (`getExternalEntries`). */
  data: 30,
  /** The trail API's answers in a shared cache (the CDN); browsers keep them for no time. */
  edge: 10,
} as const

/** No stale answers: none while revalidating, none when the server fails. */
export const TRAIL_API_CACHE_CONTROL = `public, max-age=0, s-maxage=${TRAIL_FRESHNESS.edge}, must-revalidate, stale-if-error=0`
