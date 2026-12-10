/*
 * Image sources a visitor's browser may load: the site's own media, inline images (fixtures), and
 * the site's own avatar. No zod here: the public trail's client code checks sources with these too.
 */

const MEDIA_PATH_MAX = 512
const DATA_URI_MAX = 16_384

const MEDIA_PATH = /^\/media\/(?:[A-Za-z0-9_~-][A-Za-z0-9._~-]*\/)*[A-Za-z0-9_~-][A-Za-z0-9._~-]*$/
const DATA_IMAGE = /^data:image\/(?:png|jpeg|webp|gif|avif|svg\+xml)[;,]/
const SITE_AVATAR = /^https:\/\/secure\.gravatar\.com\/avatar\/[A-Za-z0-9]+(?:\?[A-Za-z0-9=&]*)?$/

/** A path on the site's media CDN (`/media/...`). */
export const isMediaPath = (src: string) => src.length <= MEDIA_PATH_MAX && MEDIA_PATH.test(src)

/** An inline image, as fixtures use. */
export const isDataImage = (src: string) => src.length <= DATA_URI_MAX && DATA_IMAGE.test(src)

/** The site's own avatar, which next/image loads from Gravatar. */
export const isSiteAvatar = (src: string) => SITE_AVATAR.test(src)

/** An image a public card may show. */
export const isPublicImage = (src: string) => isMediaPath(src) || isDataImage(src)

/** An avatar a public card may show. */
export const isPublicAvatar = (src: string) => isPublicImage(src) || isSiteAvatar(src)
