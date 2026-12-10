import 'server-only'
import {
  generateServerClientUsingCookies,
  generateServerClientUsingReqRes,
} from '@aws-amplify/adapter-nextjs/api'
import { cookies } from 'next/headers'
import type { Schema } from '@/amplify/data/resource'
import { amplifyOutputs, userPoolOutputs } from './outputs'

export { runWithAmplifyServerContext } from './runner'

/**
 * Guest client for public pages. Used with `nextServerContext: null`, so it never
 * reads cookies and pages stay statically generated.
 */
export const publicClient = generateServerClientUsingReqRes<Schema>({
  config: amplifyOutputs,
  authMode: 'identityPool',
})

/**
 * Signed-in admin client for Server Components and Server Actions (dynamic). AppSync takes the
 * access token from the cookies; the client is configured without the identity pool so that no
 * call fetches AWS credentials it does not use.
 */
export function adminClient() {
  return generateServerClientUsingCookies<Schema>({
    config: userPoolOutputs,
    cookies,
    authMode: 'userPool',
  })
}
