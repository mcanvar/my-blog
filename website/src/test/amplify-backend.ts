import { generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto'
import { EventEmitter } from 'node:events'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'
import { Readable } from 'node:stream'
import { vi } from 'vitest'

/**
 * A stand-in for the Cognito user pool, the Cognito identity pool and AppSync, for tests of the
 * Amplify paths. Nothing leaves the process: `fetch` (Amplify's clients) and `https.request`
 * (aws-jwt-verify's JWKS download) are replaced while it runs. Tokens are real RS256 JWTs signed
 * with a key generated here, so the adapter verifies their signatures as it does in production.
 */

export const REGION = 'us-east-1'
export const USER_POOL_ID = `${REGION}_TestPool1`
export const CLIENT_ID = 'testclient0000000000000000'
export const IDENTITY_POOL_ID = `${REGION}:00000000-0000-4000-8000-000000000000`
export const GRAPHQL_URL = `https://testapi.appsync-api.${REGION}.amazonaws.com/graphql`
export const APP_ORIGIN = 'https://admin.example.test'
export const ADMIN_SUB = '11111111-2222-4333-8444-555555555555'
export const ADMIN_EMAIL = 'admin@example.test'

export const IDENTITY_HOST = `cognito-identity.${REGION}.amazonaws.com`
export const USER_POOL_HOST = `cognito-idp.${REGION}.amazonaws.com`
export const APPSYNC_HOST = new URL(GRAPHQL_URL).host

const ISSUER = `https://${USER_POOL_HOST}/${USER_POOL_ID}`
const KID = 'test-signing-key'
const signingKey = generateKeyPairSync('rsa', { modulusLength: 2048 })
/** A key the user pool does not publish: tokens signed with it are forgeries. */
const foreignKey = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwks = {
  keys: [{ ...signingKey.publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' }],
}

/** amplify_outputs.json of a backend like production's: an identity pool with guest access. */
export function testOutputs(modelIntrospection?: unknown) {
  return {
    version: '1.4',
    auth: {
      aws_region: REGION,
      user_pool_id: USER_POOL_ID,
      user_pool_client_id: CLIENT_ID,
      identity_pool_id: IDENTITY_POOL_ID,
      unauthenticated_identities_enabled: true,
      username_attributes: ['email'],
      groups: [{ ADMINS: { precedence: 0 } }],
      oauth: {
        identity_providers: [],
        domain: 'test-login.auth.us-east-1.amazoncognito.com',
        scopes: ['openid', 'email', 'aws.cognito.signin.user.admin'],
        redirect_sign_in_uri: [`${APP_ORIGIN}/api/auth/sign-in-callback`],
        redirect_sign_out_uri: [`${APP_ORIGIN}/api/auth/sign-out-callback`],
        response_type: 'code',
      },
    },
    data: {
      url: GRAPHQL_URL,
      aws_region: REGION,
      default_authorization_type: 'AMAZON_COGNITO_USER_POOLS',
      authorization_types: ['AWS_IAM'],
      ...(modelIntrospection ? { model_introspection: modelIntrospection } : {}),
    },
    storage: { aws_region: REGION, bucket_name: 'test-media-bucket' },
  }
}

/** The model introspection Amplify generates for the real schema in amplify/data/resource.ts. */
export async function schemaModelIntrospection(): Promise<unknown> {
  const [{ data }, { generateModelsSync }] = await Promise.all([
    import('../../amplify/data/resource'),
    import('@aws-amplify/graphql-generator'),
  ])
  const schema = (data as unknown as { props: { schema: { transform(): { schema: string } } } })
    .props.schema
  const files = generateModelsSync({ schema: schema.transform().schema, target: 'introspection' })
  return JSON.parse(files['model-introspection.json']!)
}

function signJwt(payload: Record<string, unknown>, key: KeyObject): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const unsigned = `${part({ kid: KID, alg: 'RS256' })}.${part(payload)}`
  return `${unsigned}.${sign('RSA-SHA256', Buffer.from(unsigned), key).toString('base64url')}`
}

export interface TokenOptions {
  /** `cognito:groups`; none when empty. */
  groups?: string[]
  /** Seconds until both tokens expire; negative for expired tokens. */
  expiresIn?: number
  /** Tokens signed with a key the user pool does not publish. */
  forge?: ('id' | 'access')[]
}

export function userPoolTokens({
  groups = ['ADMINS'],
  expiresIn = 3600,
  forge = [],
}: TokenOptions = {}) {
  const now = Math.floor(Date.now() / 1000)
  const common = {
    sub: ADMIN_SUB,
    iss: ISSUER,
    origin_jti: randomUUID(),
    event_id: randomUUID(),
    auth_time: now - 120,
    iat: now - 60,
    exp: now + expiresIn,
    jti: randomUUID(),
    ...(groups.length > 0 ? { 'cognito:groups': groups } : {}),
  }
  const key = (token: 'id' | 'access') =>
    (forge.includes(token) ? foreignKey : signingKey).privateKey
  return {
    accessToken: signJwt(
      {
        ...common,
        token_use: 'access',
        client_id: CLIENT_ID,
        username: ADMIN_SUB,
        scope: 'openid email',
      },
      key('access')
    ),
    idToken: signJwt(
      {
        ...common,
        token_use: 'id',
        aud: CLIENT_ID,
        'cognito:username': ADMIN_SUB,
        email: ADMIN_EMAIL,
        email_verified: true,
      },
      key('id')
    ),
    refreshToken: `refresh-${randomUUID()}`,
  }
}

/** The HttpOnly cookies /api/auth/sign-in-callback stores, by name. */
export function sessionCookies(options?: TokenOptions): Record<string, string> {
  const { accessToken, idToken, refreshToken } = userPoolTokens(options)
  const prefix = `CognitoIdentityServiceProvider.${CLIENT_ID}`
  return {
    [`${prefix}.LastAuthUser`]: ADMIN_SUB,
    [`${prefix}.${ADMIN_SUB}.accessToken`]: accessToken,
    [`${prefix}.${ADMIN_SUB}.idToken`]: idToken,
    [`${prefix}.${ADMIN_SUB}.refreshToken`]: refreshToken,
  }
}

export function cookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join('; ')
}

/** A mutable `cookies()` store, as Next.js gives a Server Action. */
export function cookieJar(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  return {
    values,
    get: (name: string) => (values.has(name) ? { name, value: values.get(name)! } : undefined),
    getAll: () => [...values].map(([name, value]) => ({ name, value })),
    has: (name: string) => values.has(name),
    set: (name: string, value: string) => void values.set(name, value),
    delete: (name: string | { name: string }) =>
      void values.delete(typeof name === 'string' ? name : name.name),
  }
}

export interface BackendRequest {
  host: string
  /** The API operation: X-Amz-Target's operation, the GraphQL field, or `jwks`. */
  operation: string
  authorization?: string
}

type GraphqlHandler = (field: string, variables: Record<string, unknown>) => unknown

export interface FakeBackend {
  requests: BackendRequest[]
  to(host: string): string[]
  /** Answers the next `count` calls of an operation with Cognito's throttling error. */
  throttle(operation: string, count: number): void
  /** What a refresh answers: new tokens with these options, or a revoked refresh token. */
  refresh: TokenOptions | 'revoked'
  graphql: GraphqlHandler
  restore(): void
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/x-amz-json-1.1' },
  })
}

function header(init: RequestInit | undefined, name: string): string | undefined {
  const headers = init?.headers
  if (!headers) return undefined
  if (headers instanceof Headers) return headers.get(name) ?? undefined
  const entry = Object.entries(headers as Record<string, string>).find(
    ([key]) => key.toLowerCase() === name
  )
  return entry?.[1]
}

/** Answers list queries with nothing, gets with nothing, and writes with what was written. */
export const emptyGraphql: GraphqlHandler = (field, variables) => {
  if (field.startsWith('list')) return { items: [], nextToken: null }
  if (field.startsWith('get')) return null
  const input = (variables.input ?? {}) as Record<string, unknown>
  const now = new Date().toISOString()
  return { id: randomUUID(), createdAt: now, updatedAt: now, ...input }
}

export function fakeBackend(): FakeBackend {
  const requests: BackendRequest[] = []
  const throttled = new Map<string, number>()
  const backend: FakeBackend = {
    requests,
    to: (host) => requests.filter((r) => r.host === host).map((r) => r.operation),
    throttle: (operation, count) => void throttled.set(operation, count),
    refresh: {},
    graphql: emptyGraphql,
    restore() {
      vi.unstubAllGlobals()
      https.request = originalRequest
      syncBuiltinESMExports()
    },
  }

  function isThrottled(operation: string): boolean {
    const left = throttled.get(operation) ?? 0
    if (left > 0) throttled.set(operation, left - 1)
    return left > 0
  }

  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input)
    const target = header(init, 'x-amz-target')
    const operation = target?.split('.').pop() ?? ''
    if (url.host === APPSYNC_HOST) {
      const { query, variables } = JSON.parse(String(init?.body)) as {
        query: string
        variables: Record<string, unknown>
      }
      const field = /\{\s*(\w+)/.exec(query)?.[1] ?? ''
      requests.push({
        host: url.host,
        operation: field,
        authorization: header(init, 'authorization'),
      })
      return json({ data: { [field]: backend.graphql(field, variables ?? {}) } })
    }
    requests.push({ host: url.host, operation })
    if (isThrottled(operation)) {
      return json({ __type: 'TooManyRequestsException', message: 'Rate exceeded' }, 400)
    }
    if (url.host === IDENTITY_HOST && operation === 'GetId') {
      return json({ IdentityId: `${REGION}:identity-1` })
    }
    if (url.host === IDENTITY_HOST && operation === 'GetCredentialsForIdentity') {
      return json({
        IdentityId: `${REGION}:identity-1`,
        Credentials: {
          AccessKeyId: 'ASIATESTACCESSKEY',
          SecretKey: 'test-secret-key',
          SessionToken: 'test-session-token',
          Expiration: Math.floor(Date.now() / 1000) + 3600,
        },
      })
    }
    if (url.host === USER_POOL_HOST && operation === 'GetTokensFromRefreshToken') {
      if (backend.refresh === 'revoked') {
        return json(
          { __type: 'NotAuthorizedException', message: 'Refresh Token has been revoked' },
          400
        )
      }
      const tokens = userPoolTokens(backend.refresh)
      return json({
        AuthenticationResult: {
          AccessToken: tokens.accessToken,
          IdToken: tokens.idToken,
          ExpiresIn: 3600,
          TokenType: 'Bearer',
        },
      })
    }
    throw new Error(`Unexpected request in a test: ${operation || 'GET'} ${url.href}`)
  })

  const originalRequest = https.request
  https.request = ((uri: string | URL, _options: unknown, respond: (res: Readable) => void) => {
    const url = new URL(uri)
    requests.push({ host: url.host, operation: 'jwks' })
    const request = Object.assign(new EventEmitter(), {
      end() {
        if (url.href !== `${ISSUER}/.well-known/jwks.json`) {
          queueMicrotask(() => request.emit('error', new Error(`Unexpected request ${url.href}`)))
          return
        }
        const response = Object.assign(Readable.from([Buffer.from(JSON.stringify(jwks))]), {
          statusCode: 200,
          headers: { 'content-type': 'application/json' },
        })
        queueMicrotask(() => respond(response))
      },
      destroy() {},
    })
    return request
  }) as unknown as typeof https.request
  syncBuiltinESMExports()

  return backend
}
