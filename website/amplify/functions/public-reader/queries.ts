import type { QueryCommandInput, QueryCommandOutput } from '@aws-sdk/lib-dynamodb'
import { toTrailItem } from '../../../src/lib/data/mappers'
import { publicEntry, unreadableContent } from '../../../src/lib/trail/item'
import { externalEntrySchema } from '../../../src/lib/trail/schemas'
import { LOCALES, type Locale } from '../../../src/lib/types'

export type QueryFn = (
  input: QueryCommandInput
) => Promise<Pick<QueryCommandOutput, 'Items' | 'LastEvaluatedKey'>>

/** One JSON line per event; ids only, never an item's content. */
export type ReaderLog = (entry: { outcome: string } & Record<string, unknown>) => void

type Item = Record<string, unknown>

export function encodeToken(key: Record<string, unknown> | undefined): string | null {
  return key ? Buffer.from(JSON.stringify(key)).toString('base64url') : null
}

export function decodeToken(token: string | null | undefined): Record<string, unknown> | undefined {
  if (!token) return undefined
  try {
    const parsed = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'))
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/** PUBLISHED, or SCHEDULED whose time has come — either way only once publishedAt has passed. */
export function isLive(item: Item, now: string): boolean {
  return (
    (item.status === 'PUBLISHED' || item.status === 'SCHEDULED') &&
    typeof item.publishedAt === 'string' &&
    item.publishedAt <= now
  )
}

export async function listPublishedPosts(
  query: QueryFn,
  table: string,
  args: { locale: string; limit?: number | null; nextToken?: string | null },
  now = new Date().toISOString()
) {
  const limit = args.limit && args.limit > 0 && args.limit <= 100 ? args.limit : 50
  const result = await query({
    TableName: table,
    IndexName: 'byLocale',
    KeyConditionExpression: '#locale = :locale AND #publishedAt <= :now',
    FilterExpression: '#status IN (:published, :scheduled)',
    ExpressionAttributeNames: {
      '#locale': 'locale',
      '#publishedAt': 'publishedAt',
      '#status': 'status',
    },
    ExpressionAttributeValues: {
      ':locale': args.locale,
      ':now': now,
      ':published': 'PUBLISHED',
      ':scheduled': 'SCHEDULED',
    },
    ScanIndexForward: false,
    Limit: limit,
    ExclusiveStartKey: decodeToken(args.nextToken),
  })
  return {
    items: (result.Items ?? []).filter((item) => isLive(item, now)),
    nextToken: encodeToken(result.LastEvaluatedKey),
  }
}

export async function getPublishedPost(
  query: QueryFn,
  table: string,
  args: { locale: string; slug: string },
  now = new Date().toISOString()
) {
  const result = await query({
    TableName: table,
    IndexName: 'bySlug',
    KeyConditionExpression: '#slug = :slug AND #locale = :locale',
    ExpressionAttributeNames: { '#slug': 'slug', '#locale': 'locale' },
    ExpressionAttributeValues: { ':slug': args.slug, ':locale': args.locale },
    Limit: 10,
  })
  return (result.Items ?? []).find((item) => isLive(item, now)) ?? null
}

export async function listApprovedComments(
  query: QueryFn,
  table: string,
  args: { postId: string }
) {
  const items: Item[] = []
  let startKey: Record<string, unknown> | undefined
  do {
    const result = await query({
      TableName: table,
      IndexName: 'byPost',
      KeyConditionExpression: '#postId = :postId',
      FilterExpression: '#status = :approved',
      ExpressionAttributeNames: { '#postId': 'postId', '#status': 'status' },
      ExpressionAttributeValues: { ':postId': args.postId, ':approved': 'APPROVED' },
      ScanIndexForward: true,
      ExclusiveStartKey: startKey,
    })
    items.push(...(result.Items ?? []).filter((item) => item.status === 'APPROVED'))
    startKey = result.LastEvaluatedKey
  } while (startKey && items.length < 1000)
  return items
}

/** APPROVED and meant for this trail: checked again on every row, whatever the index returned. */
export function isPublicOn(item: Item, locale: string): boolean {
  return item.status === 'APPROVED' && Array.isArray(item.locales) && item.locales.includes(locale)
}

/** The fields a visitor may see, with the entry in the words of the trail it is shown on. */
export interface PublicTrailItem {
  id: string
  source: string
  occurredAt: string
  href: string | null
  lang: string | null
  size: string
  /** JSON text. */
  payload: string
}

type Shaped = { item: PublicTrailItem } | { problem: string; field?: string }

/** Builds the public shape from a row, through the same schema the site checks it with. */
export function toPublicTrailItem(row: Item, locale: Locale): Shaped {
  const item = toTrailItem(row)
  if (!item || unreadableContent(item.entry)) return { problem: 'unreadable' }
  const entry = publicEntry(item, locale)
  if (!entry) return { problem: 'not_public' }
  const parsed = externalEntrySchema.safeParse(entry)
  if (!parsed.success) {
    return { problem: 'invalid', field: parsed.error.issues[0]?.path.join('.') }
  }
  const { id, source, occurredAt, href, lang, size, payload } = parsed.data
  return {
    item: {
      id,
      source,
      occurredAt: new Date(occurredAt).toISOString(),
      href,
      lang: lang ?? null,
      size,
      payload: JSON.stringify(payload),
    },
  }
}

export async function listTrailItems(
  query: QueryFn,
  table: string,
  args: { locale: string; limit?: number | null; nextToken?: string | null },
  log: ReaderLog
): Promise<{ items: PublicTrailItem[]; nextToken: string | null }> {
  const locale = LOCALES.find((l) => l === args.locale)
  if (!locale) return { items: [], nextToken: null }
  const limit = args.limit && args.limit > 0 && args.limit <= 100 ? args.limit : 50
  const result = await query({
    TableName: table,
    IndexName: 'byStatus',
    KeyConditionExpression: '#status = :approved',
    FilterExpression: 'contains(#locales, :locale)',
    ExpressionAttributeNames: { '#status': 'status', '#locales': 'locales' },
    ExpressionAttributeValues: { ':approved': 'APPROVED', ':locale': locale },
    ScanIndexForward: false,
    Limit: limit,
    ExclusiveStartKey: decodeToken(args.nextToken),
  })
  const items: PublicTrailItem[] = []
  for (const row of result.Items ?? []) {
    const id = typeof row.id === 'string' ? row.id.slice(0, 256) : null
    if (!isPublicOn(row, locale)) {
      log({ outcome: 'trail_item_withheld', id })
      continue
    }
    const shaped = toPublicTrailItem(row, locale)
    if ('item' in shaped) items.push(shaped.item)
    else log({ outcome: 'trail_item_dropped', id, reason: shaped.problem, field: shaped.field })
  }
  return { items, nextToken: encodeToken(result.LastEvaluatedKey) }
}

/**
 * Amplify Gen 2 invokes function handlers with `{ typeName, fieldName, arguments, identity, ... }`
 * (fieldName at the top level, not under `info` like a plain AppSync Lambda resolver).
 */
export interface PublicReaderEvent {
  fieldName?: string
  info?: { fieldName?: string }
  arguments?: Record<string, unknown>
}

export async function routePublicQuery(
  event: PublicReaderEvent,
  query: QueryFn,
  tables: { post: string; comment: string; externalItem: string },
  log: ReaderLog
) {
  const args = event.arguments ?? {}
  const fieldName = event.fieldName ?? event.info?.fieldName
  switch (fieldName) {
    case 'listPublishedPosts':
      return listPublishedPosts(query, tables.post, {
        locale: String(args.locale),
        limit: typeof args.limit === 'number' ? args.limit : null,
        nextToken: typeof args.nextToken === 'string' ? args.nextToken : null,
      })
    case 'getPublishedPost':
      return getPublishedPost(query, tables.post, {
        locale: String(args.locale),
        slug: String(args.slug),
      })
    case 'listApprovedComments':
      return listApprovedComments(query, tables.comment, { postId: String(args.postId) })
    case 'listTrailItems':
      return listTrailItems(
        query,
        tables.externalItem,
        {
          locale: String(args.locale),
          limit: typeof args.limit === 'number' ? args.limit : null,
          nextToken: typeof args.nextToken === 'string' ? args.nextToken : null,
        },
        log
      )
    default:
      throw new Error(`Unknown field ${fieldName ?? '(none)'}`)
  }
}
