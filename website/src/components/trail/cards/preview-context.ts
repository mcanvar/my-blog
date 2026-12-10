'use client'

import { createContext } from 'react'

/**
 * True inside the admin's previews (the card gallery and the inbox): a card shows itself as a
 * visitor sees it before acting on it, and loads nothing from elsewhere when it is clicked. A
 * YouTube card there links to the original instead of loading YouTube's player.
 */
export const PreviewContext = createContext(false)

/** Sources whose card plays the item on the site, with a control of its own instead of a link. */
const PLAYS_ON_SITE = new Set(['youtube'])

/** True when the card brings its own control rather than the shell's link to the original. */
export function hasOwnAction(
  entry: { source: string; href: string | null },
  preview: boolean
): boolean {
  return !entry.href || (PLAYS_ON_SITE.has(entry.source) && !preview)
}
