import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, QueryCommand, type QueryCommandInput } from '@aws-sdk/lib-dynamodb'
import { routePublicQuery, type PublicReaderEvent, type ReaderLog } from './queries'

const documents = DynamoDBDocumentClient.from(new DynamoDBClient({}))
const query = (input: QueryCommandInput) => documents.send(new QueryCommand(input))

const log: ReaderLog = (entry) => {
  console.log(JSON.stringify({ source: 'public-reader', ...entry }))
}

function tables() {
  const post = process.env.POST_TABLE
  const comment = process.env.COMMENT_TABLE
  const externalItem = process.env.EXTERNAL_ITEM_TABLE
  if (!post || !comment || !externalItem)
    throw new Error('POST_TABLE / COMMENT_TABLE / EXTERNAL_ITEM_TABLE are not configured')
  return { post, comment, externalItem }
}

export const handler = async (event: PublicReaderEvent) =>
  routePublicQuery(event, query, tables(), log)
