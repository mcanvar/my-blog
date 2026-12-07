import { Bricolage_Grotesque, JetBrains_Mono, Literata } from 'next/font/google'

/**
 * Display & UI. The width axis gives condensed titles in the spirit of the old Barlow Semi Condensed;
 * the optical-size axis keeps large titles tight. Preloaded: titles are on every first screen.
 */
export const displayFont = Bricolage_Grotesque({
  subsets: ['latin', 'latin-ext'],
  axes: ['opsz', 'wdth'],
  variable: '--ff-display',
  display: 'swap',
})

/**
 * Long-form reading. No optical-size axis and no preload: preloading it (with italics) put ~300 KB
 * of fonts ahead of the first paint on phones. It swaps in over a metric-matched Georgia fallback.
 */
export const bodyFont = Literata({
  subsets: ['latin', 'latin-ext'],
  style: ['normal', 'italic'],
  variable: '--ff-body',
  display: 'swap',
  preload: false,
})

export const monoFont = JetBrains_Mono({
  subsets: ['latin', 'latin-ext'],
  variable: '--ff-mono',
  display: 'swap',
  preload: false,
})

export const fontVariables = `${displayFont.variable} ${bodyFont.variable} ${monoFont.variable}`
