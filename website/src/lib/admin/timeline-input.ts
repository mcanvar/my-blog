import { z } from 'zod'
import { CARD_SIZES, YOUTUBE_KINDS } from '../trail/entry'
import { LOCALES } from '../types'

/*
 * What the inbox's actions accept from the browser, before the shared rules look at it. A ceiling
 * against junk only: the rules apply the real limits, with reasons the owner can read.
 */

const TEXT_MAX = 5000

export const itemIdSchema = z.string().min(1).max(300)

const captionsSchema = z.strictObject({
  title: z.string().max(TEXT_MAX).nullable(),
  place: z.string().max(TEXT_MAX).nullable(),
  alts: z.array(z.string().max(TEXT_MAX)).max(100),
})

/** A change the owner makes in the inbox. Copies are never among them: the server records those. */
export const inboxPatchSchema = z.strictObject({
  status: z.enum(['PENDING', 'APPROVED', 'HIDDEN']).optional(),
  kind: z.enum(YOUTUBE_KINDS).optional(),
  size: z.enum(CARD_SIZES).optional(),
  locales: z.array(z.enum(LOCALES)).min(1).max(LOCALES.length).optional(),
  captions: z.partialRecord(z.enum(LOCALES), captionsSchema).optional(),
})
