/*
 * An in-memory stand-in for DynamoDB, as far as the trail-sync Lambda uses it: GetItem,
 * BatchGetItem, PutItem and UpdateItem by `id`, with the condition and update expressions it
 * writes (attribute_exists, attribute_not_exists, attribute_type, =, AND, OR, parentheses; SET and
 * REMOVE). Like DynamoDB, it refuses a name or value placeholder that no expression uses, and a
 * failed condition throws ConditionalCheckFailedException.
 */

export type Row = Record<string, unknown>

export interface WriteRequest {
  TableName: string
  Key?: { id: string }
  Item?: Row
  UpdateExpression?: string
  ConditionExpression?: string
  ExpressionAttributeNames?: Record<string, string>
  ExpressionAttributeValues?: Record<string, unknown>
}

class DynamoError extends Error {
  constructor(name: string, message: string) {
    super(message)
    this.name = name
  }
}

function placeholders(request: WriteRequest) {
  const text = `${request.UpdateExpression ?? ''} ${request.ConditionExpression ?? ''}`
  const used = new Set(text.match(/[#:][A-Za-z0-9_]+/g) ?? [])
  for (const key of [
    ...Object.keys(request.ExpressionAttributeNames ?? {}),
    ...Object.keys(request.ExpressionAttributeValues ?? {}),
  ]) {
    if (!used.has(key))
      throw new DynamoError('ValidationException', `Value provided unused in expressions: ${key}`)
  }
  if (
    request.ExpressionAttributeValues &&
    Object.keys(request.ExpressionAttributeValues).length === 0
  )
    throw new DynamoError('ValidationException', 'ExpressionAttributeValues must not be empty')
  const name = (token: string) => {
    if (!token.startsWith('#')) return token
    const value = request.ExpressionAttributeNames?.[token]
    if (value === undefined) throw new DynamoError('ValidationException', `Unknown name ${token}`)
    return value
  }
  const value = (token: string) => {
    if (!request.ExpressionAttributeValues || !(token in request.ExpressionAttributeValues))
      throw new DynamoError('ValidationException', `Unknown value ${token}`)
    return request.ExpressionAttributeValues[token]
  }
  return { name, value }
}

function typeOf(value: unknown): string {
  if (value === null) return 'NULL'
  if (typeof value === 'string') return 'S'
  if (typeof value === 'number') return 'N'
  if (typeof value === 'boolean') return 'BOOL'
  if (Array.isArray(value)) return 'L'
  return 'M'
}

/** True when `row` (or no row) satisfies the condition. */
export function satisfies(row: Row | undefined, request: WriteRequest): boolean {
  const expression = request.ConditionExpression
  if (!expression) return true
  const { name, value } = placeholders(request)
  const tokens = expression.match(/\(|\)|,|=|[A-Za-z_]+\(|[#:]?[A-Za-z0-9_]+/g) ?? []
  let at = 0
  const next = () => tokens[at++]
  const peek = () => tokens[at]
  const expect = (token: string) => {
    if (next() !== token) throw new DynamoError('ValidationException', `Expected ${token}`)
  }
  const has = (field: string) => !!row && Object.hasOwn(row, field)

  function primary(): boolean {
    const token = next()
    if (token === '(') {
      const result = or()
      expect(')')
      return result
    }
    if (token === 'attribute_exists(' || token === 'attribute_not_exists(') {
      const field = name(next()!)
      expect(')')
      return token === 'attribute_exists(' ? has(field) : !has(field)
    }
    if (token === 'attribute_type(') {
      const field = name(next()!)
      expect(',')
      const type = value(next()!)
      expect(')')
      return has(field) && typeOf(row![field]) === type
    }
    if (token?.startsWith('#')) {
      const field = name(token)
      expect('=')
      const expected = value(next()!)
      return has(field) && JSON.stringify(row![field]) === JSON.stringify(expected)
    }
    throw new DynamoError('ValidationException', `Unexpected ${token}`)
  }
  function and(): boolean {
    let result = primary()
    while (peek() === 'AND') {
      next()
      const right = primary()
      result = result && right
    }
    return result
  }
  function or(): boolean {
    let result = and()
    while (peek() === 'OR') {
      next()
      const right = and()
      result = result || right
    }
    return result
  }
  const result = or()
  if (at !== tokens.length) throw new DynamoError('ValidationException', 'Trailing tokens')
  return result
}

/** The row after the update expression. */
export function updated(row: Row | undefined, request: WriteRequest): Row {
  const { name, value } = placeholders(request)
  const next: Row = { ...row, id: request.Key!.id }
  const clauses = (request.UpdateExpression ?? '').split(/\b(?=SET |REMOVE )/)
  for (const clause of clauses.map((c) => c.trim()).filter(Boolean)) {
    if (clause.startsWith('SET ')) {
      for (const part of clause.slice(4).split(',')) {
        const [field, assigned] = part.split('=').map((s) => s.trim())
        next[name(field!)] = structuredClone(value(assigned!))
      }
    } else if (clause.startsWith('REMOVE ')) {
      for (const field of clause.slice(7).split(',')) delete next[name(field.trim())]
    } else throw new DynamoError('ValidationException', `Unknown clause ${clause}`)
  }
  return next
}

export interface FakeTables {
  tables: Map<string, Map<string, Row>>
  table(name: string): Map<string, Row>
  /** Every write that ran, in order. */
  writes: { table: string; op: 'put' | 'update'; id: string }[]
  get(table: string, id: string): Row | undefined
  batchGet(table: string, ids: string[]): Row[]
  put(request: WriteRequest): void
  update(request: WriteRequest): void
}

const conditionFailed = () =>
  new DynamoError('ConditionalCheckFailedException', 'The conditional request failed')

export function fakeTables(): FakeTables {
  const tables = new Map<string, Map<string, Row>>()
  const table = (name: string) => {
    if (!tables.has(name)) tables.set(name, new Map())
    return tables.get(name)!
  }
  const fake: FakeTables = {
    tables,
    table,
    writes: [],
    get: (name, id) => structuredClone(table(name).get(id)),
    batchGet: (name, ids) =>
      ids.flatMap((id) => (table(name).has(id) ? [structuredClone(table(name).get(id)!)] : [])),
    put(request) {
      const id = request.Item!.id as string
      if (!satisfies(table(request.TableName).get(id), request)) throw conditionFailed()
      table(request.TableName).set(id, structuredClone(request.Item!))
      fake.writes.push({ table: request.TableName, op: 'put', id })
    },
    update(request) {
      const id = request.Key!.id
      const rows = table(request.TableName)
      if (!satisfies(rows.get(id), request)) throw conditionFailed()
      rows.set(id, updated(rows.get(id), request))
      fake.writes.push({ table: request.TableName, op: 'update', id })
    },
  }
  return fake
}
