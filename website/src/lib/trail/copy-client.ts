import {
  presignCopiesAction,
  recordCopiesAction,
  type CopyTarget,
} from '@/app/admin/actions/copies'
import { MAX_UPLOAD_BYTES } from '../media/paths'
import { encodeWebp, postToS3, type SourceArea } from '../media/upload'
import { missingCopies, type RemoteMedia } from './copies'
import { AVATAR_COPY_SIZE, copyArea, copyPlan, copySize, type CopySize } from './copy-files'
import type { TrailItem } from './item'
import { mediaName, withEntryChanges, type TrailItemPatch } from './moderation'

/*
 * Copying an item's images to the site, in the admin's browser: each image the item still needs
 * is fetched through the site's own route, one at a time, decoded, drawn again as WebP at the
 * site's sizes and uploaded with POSTs the server presigned; then the server checks the copies
 * and records them, approving the item in the same update when asked to.
 */

export const SOURCE_IMAGE_ROUTE = '/admin/timeline/source-image'

export type CopyStep =
  { phase: 'copying' | 'uploading'; done: number; total: number } | { phase: 'saving' }

export interface CopyOutcome {
  /** True when every image is on the site now. */
  ok: boolean
  approved: boolean
  /** Images this run recorded as copied. */
  recorded: number
  /** What went wrong, image by image, in words the owner can act on. */
  problems: string[]
}

class SignedOut extends Error {}

interface Encoded {
  media: RemoteMedia
  size: CopySize
  /** The WebP files, by width. */
  files: Map<number, Blob>
}

const isAvatar = (media: RemoteMedia) => media.role === 'avatar' || media.role === 'quote-avatar'
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const reasonOf = (error: unknown) =>
  error instanceof Error && error.message ? error.message : 'Something went wrong.'

/** Only one item copies at a time, so the browser never asks the route for two images at once. */
let active: string | null = null
const listeners = new Set<() => void>()
export const copyLock = {
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  current: () => active,
  take(id: string) {
    if (active !== null) return false
    active = id
    listeners.forEach((listener) => listener())
    return true
  },
  release(id: string) {
    if (active !== id) return
    active = null
    listeners.forEach((listener) => listener())
  },
}

async function fetchSource(item: TrailItem, media: RemoteMedia): Promise<Blob> {
  const query = new URLSearchParams({ item: item.id, key: media.key })
  const response = await fetch(`${SOURCE_IMAGE_ROUTE}?${query}`, {
    redirect: 'manual',
    cache: 'no-store',
    credentials: 'same-origin',
  })
  // The proxy sends a signed-out request to the sign-in page.
  if (response.type === 'opaqueredirect' || response.status === 401) throw new SignedOut()
  if (!response.ok) {
    const plain = response.headers.get('content-type')?.startsWith('text/plain')
    const reason = plain ? (await response.text()).slice(0, 300) : ''
    throw new Error(reason || `The site could not fetch it (HTTP ${response.status}).`)
  }
  return response.blob()
}

async function encode(item: TrailItem, media: RemoteMedia, source: Blob): Promise<Encoded> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(source)
  } catch {
    throw new Error('it could not be read as an image.')
  }
  try {
    const size = copySize(media.role, bitmap)
    const plan = size && copyPlan(item, media, size)
    if (!size || !plan)
      throw new Error(
        `at ${bitmap.width}×${bitmap.height} pixels it is too small or too large to copy.`
      )
    // An avatar's middle square, a YouTube picture's middle in its card's shape, or all of it.
    const area: SourceArea | undefined = copyArea(media.role, bitmap, size)
    const files = new Map<number, Blob>()
    for (const { width } of plan.files) {
      const blob = await encodeWebp(bitmap, width, area)
      if (blob.type !== 'image/webp')
        throw new Error('this browser cannot make WebP images. Copy it in Chrome, Edge or Firefox.')
      if (blob.size > MAX_UPLOAD_BYTES) throw new Error('it is larger than 10 MB as WebP.')
      files.set(width, blob)
    }
    return { media, size, files }
  } finally {
    bitmap.close()
  }
}

/**
 * Copies the images the item needs that have no copy yet and records them; with `approve` (the
 * owner's other changes, possibly none) the item is approved in the same update, but only when
 * every image was copied. With `then` 'save', those changes are made without approving: an
 * approved YouTube item made another kind of card needs that card's picture first. Whatever was
 * copied is recorded either way, so trying again resumes.
 */
export async function copyItemImages(
  item: TrailItem,
  approve: TrailItemPatch | null,
  onStep: (step: CopyStep) => void,
  then: 'approve' | 'save' = 'approve'
): Promise<CopyOutcome> {
  // The images of the card as the change leaves it: another kind of card draws another picture.
  const entry = approve ? withEntryChanges(item.entry, approve) : item.entry
  const missing = missingCopies(entry, item.copies)
  const outcome = (problems: string[], recorded = 0, approved = false): CopyOutcome => ({
    ok: problems.length === 0,
    approved,
    recorded,
    problems,
  })
  if (!missing)
    return outcome(['An image of this item is at an address the site does not copy from.'])

  const problems: string[] = []
  const encoded = new Map<string, Encoded>()
  const total = missing.length
  let done = 0
  const copyOne = async (media: RemoteMedia) => {
    onStep({ phase: 'copying', done: done + 1, total })
    try {
      encoded.set(media.key, await encode(item, media, await fetchSource(item, media)))
    } catch (error) {
      if (error instanceof SignedOut) throw error
      problems.push(`${capitalized(mediaName(media))}: ${reasonOf(error)}`)
    }
    done++
  }

  try {
    // An avatar has a fixed size, so the server can say whether it is on the site already before
    // it is fetched; the other images are measured first.
    const avatars = missing.filter(isAvatar)
    for (const media of missing) if (!isAvatar(media)) await copyOne(media)
    const sizes = [
      ...[...encoded.values()].map(({ media, size }) => ({ key: media.key, ...size })),
      ...avatars.map(({ key }) => ({ key, width: AVATAR_COPY_SIZE, height: AVATAR_COPY_SIZE })),
    ]
    let targets: CopyTarget[] = []
    if (sizes.length > 0) {
      const presigned = await presignCopiesAction(item.id, sizes)
      if (!presigned.ok) return outcome([...problems, presigned.error])
      targets = presigned.images
    }
    const present = new Set(targets.filter((t) => t.present).map((t) => t.key))
    for (const media of avatars) {
      if (present.has(media.key)) done++
      else await copyOne(media)
    }

    const ready = targets.filter((t) => t.present).map(({ key, path }) => ({ key, path }))
    const uploads = targets.filter(
      (t): t is Extract<CopyTarget, { present: false }> => !t.present && encoded.has(t.key)
    )
    for (const [i, target] of uploads.entries()) {
      onStep({ phase: 'uploading', done: i + 1, total: uploads.length })
      const image = encoded.get(target.key)!
      try {
        for (const upload of target.uploads) {
          const blob = image.files.get(upload.width)
          if (!blob) throw new Error('the site asked for another size than was made.')
          await postToS3(upload, blob)
        }
        ready.push({ key: target.key, path: target.path })
      } catch (error) {
        problems.push(
          `${capitalized(mediaName(image.media))}: it could not be uploaded (${reasonOf(error)}).`
        )
      }
    }

    const approving = approve !== null && problems.length === 0
    if (ready.length === 0 && !approving) return outcome(problems)
    onStep({ phase: 'saving' })
    const result = await recordCopiesAction(
      item.id,
      ready,
      approving ? approve : null,
      ...(then === 'save' ? (['save'] as const) : [])
    )
    if (!result.ok) return outcome([...problems, result.error], result.recorded)
    return outcome(problems, result.recorded, result.approved)
  } catch (error) {
    if (error instanceof SignedOut)
      return outcome([...problems, 'You are signed out. Sign in again, then try again.'])
    throw error
  }
}
