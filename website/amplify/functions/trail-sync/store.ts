import {
  BatchGetCommand,
  GetCommand,
  PutCommand,
  UpdateCommand,
  type BatchGetCommandOutput,
  type GetCommandOutput,
} from '@aws-sdk/lib-dynamodb'
import { readJson, toSourceState, toTrailItem } from '../../../src/lib/data/mappers'
import type { TrailItem } from '../../../src/lib/trail/item'
import type { RunRecord, StateStore, SyncStore } from '../../../src/lib/trail/sync/run'
import type { StoredRow } from '../../../src/lib/trail/sync/write'

export type DocumentCommand = BatchGetCommand | GetCommand | PutCommand | UpdateCommand
/** `DynamoDBDocumentClient.send`, or a fake table in tests. */
export type Send = (command: DocumentCommand) => Promise<unknown>

export interface SyncTables {
  externalItem: string
  sourceState: string
}

type Row = Record<string, unknown>

const isConditionFailure = (error: unknown) =>
  error instanceof Error && error.name === 'ConditionalCheckFailedException'

/** True when the command ran; false when its condition did not hold. */
async function conditional(send: Send, command: PutCommand | UpdateCommand): Promise<boolean> {
  try {
    await send(command)
    return true
  } catch (error) {
    if (isConditionFailure(error)) return false
    throw error
  }
}

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** An item shaped like the ones AppSync writes, so the admin API reads it unchanged. */
export function itemRow(item: TrailItem): Row {
  const { entry } = item
  return {
    id: item.id,
    __typename: 'ExternalItem',
    source: entry.source,
    externalId: item.id.slice(entry.source.length + 1),
    status: item.status,
    occurredAt: entry.occurredAt,
    url: entry.href ?? undefined,
    lang: entry.lang,
    size: entry.size,
    locales: item.locales,
    // JSON fields as JSON text, as the admin writes them; the mappers read either form.
    payload: JSON.stringify(entry.payload),
    approvedAt: item.approvedAt ?? undefined,
    syncedAt: item.syncedAt ?? undefined,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  }
}

function storedRow(raw: Row): StoredRow {
  return {
    item: toTrailItem(raw),
    payload: readJson(raw.payload),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  }
}

/** `SET` the values and `REMOVE` the nulls, with every name and value as a placeholder. */
function assignments(fields: Record<string, unknown>) {
  const names: Record<string, string> = {}
  const values: Record<string, unknown> = {}
  const set: string[] = []
  const remove: string[] = []
  for (const [field, value] of Object.entries(fields)) {
    names[`#${field}`] = field
    if (value === null) remove.push(`#${field}`)
    else {
      values[`:${field}`] = value
      set.push(`#${field} = :${field}`)
    }
  }
  const expression = [
    set.length ? `SET ${set.join(', ')}` : '',
    remove.length ? `REMOVE ${remove.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' ')
  return { expression, names, values }
}

/** A condition that `field` still holds `seen`, where null stands for no value. */
function still(
  field: string,
  seen: string | null,
  names: Record<string, string>,
  values: Record<string, unknown>
): string {
  names[`#${field}`] = field
  if (seen === null) {
    values[':null'] = 'NULL'
    return `(attribute_not_exists(#${field}) OR attribute_type(#${field}, :null))`
  }
  values[`:seen_${field}`] = seen
  return `#${field} = :seen_${field}`
}

/**
 * Reads and writes the two tables directly (no AppSync round trip), with only the item-level
 * permissions granted in backend.ts. Every write is conditional, so it is safe to repeat and never
 * undoes a change made since the row was read.
 */
export function dynamoStores(
  tables: SyncTables,
  send: Send
): { items: SyncStore; states: StateStore } {
  const items: SyncStore = {
    async read(ids) {
      const rows = new Map<string, StoredRow>()
      let keys = ids.map((id) => ({ id }))
      for (let attempt = 0; keys.length > 0; attempt++) {
        if (attempt > 0) {
          if (attempt > 4) throw new Error('Some items could not be read')
          await pause(50 * 2 ** attempt)
        }
        const answer = (await send(
          new BatchGetCommand({
            RequestItems: { [tables.externalItem]: { Keys: keys, ConsistentRead: true } },
          })
        )) as BatchGetCommandOutput
        for (const raw of answer.Responses?.[tables.externalItem] ?? []) {
          if (typeof raw.id === 'string') rows.set(raw.id, storedRow(raw))
        }
        keys = (answer.UnprocessedKeys?.[tables.externalItem]?.Keys ?? []) as { id: string }[]
      }
      return rows
    },

    create(item) {
      return conditional(
        send,
        new PutCommand({
          TableName: tables.externalItem,
          Item: itemRow(item),
          ConditionExpression: 'attribute_not_exists(#id)',
          ExpressionAttributeNames: { '#id': 'id' },
        })
      )
    },

    update(id, { payload, syncedAt }, seen) {
      const { expression, names, values } = assignments({
        payload: JSON.stringify(payload),
        syncedAt,
        updatedAt: syncedAt,
      })
      names['#id'] = 'id'
      const condition = `attribute_exists(#id) AND ${still('updatedAt', seen, names, values)}`
      return conditional(
        send,
        new UpdateCommand({
          TableName: tables.externalItem,
          Key: { id },
          UpdateExpression: expression,
          ConditionExpression: condition,
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
        })
      )
    },
  }

  const states: StateStore = {
    async read(source) {
      const answer = (await send(
        new GetCommand({ TableName: tables.sourceState, Key: { id: source }, ConsistentRead: true })
      )) as GetCommandOutput
      return answer.Item ? toSourceState(answer.Item) : null
    },

    async record(source, run: RunRecord, seen) {
      const { lastRunAt, lastResult, lastError, cursor, backfilledTo } = run
      const report = {
        lastRunAt,
        lastResult: JSON.stringify(lastResult),
        lastError,
        updatedAt: lastRunAt,
      }
      const write = (
        fields: Record<string, unknown>,
        guard: (names: Record<string, string>, values: Row) => string
      ) => {
        const { expression, names, values } = assignments(fields)
        names['#id'] = 'id'
        const condition = `attribute_exists(#id)${guard(names, values)}`
        return conditional(
          send,
          new UpdateCommand({
            TableName: tables.sourceState,
            Key: { id: source },
            UpdateExpression: expression,
            ConditionExpression: condition,
            ExpressionAttributeNames: names,
            ExpressionAttributeValues: values,
          })
        )
      }
      const placed = await write(
        { ...report, cursor, backfilledTo },
        (names, values) =>
          ` AND ${still('cursor', seen.cursor, names, values)}` +
          ` AND ${still('configuredAt', seen.configuredAt, names, values)}`
      )
      // Another run moved the place, or the owner changed the settings: report, keep their place.
      if (!placed) await write(report, () => '')
    },
  }

  return { items, states }
}
