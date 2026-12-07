import dynamic from 'next/dynamic'

/*
 * External cards, their shell and the registry are a chunk of their own, so pages of posts only
 * never fetch them. The server renders them in place and preloads the chunk with the page. No
 * Suspense boundary on purpose: React would stream a bounded card in after the trail instead of
 * putting it in the HTML where it belongs.
 */
export const LazyExternalCard = dynamic(() => import('./ExternalCard').then((m) => m.ExternalCard))
