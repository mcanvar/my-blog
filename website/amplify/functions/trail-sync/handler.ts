import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import type { SyncLog } from '../../../src/lib/trail/sync'
import { handleSyncEvent, type SyncEvent } from './events'
import { youtubeKey } from './secrets'
import { dynamoStores, type Send } from './store'

const documents = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
})
const send: Send = (command) => documents.send(command as never)

const log: SyncLog = (entry) => {
  console.log(JSON.stringify({ source: 'trail-sync', ...entry }))
}

function tables() {
  const externalItem = process.env.EXTERNAL_ITEM_TABLE
  const sourceState = process.env.SOURCE_STATE_TABLE
  if (!externalItem || !sourceState)
    throw new Error('EXTERNAL_ITEM_TABLE / SOURCE_STATE_TABLE are not configured')
  return { externalItem, sourceState }
}

export const handler = async (event: SyncEvent) =>
  handleSyncEvent(event, {
    ...dynamoStores(tables(), send),
    fetch: globalThis.fetch,
    now: () => new Date(),
    log,
    // Read on every invocation: a key added after the deploy is used once Amplify resolves it.
    secrets: { youtube: youtubeKey(process.env) },
  })
