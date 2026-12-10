import type { AmplifyContext } from 'aws-amplify'
import { withThrottleRetry } from '../amplify/retry'

export const ADMIN_GROUP = 'ADMINS'

export interface AdminSession {
  sub: string
  email: string
}

/**
 * The admin in the session cookies, or null. Reads the user pool tokens only: their signatures are
 * verified and expired ones refreshed, as with `fetchAuthSession`, which would also fetch identity
 * pool credentials that no admin check needs. A throttled refresh is tried again; any other
 * failure is a refusal.
 */
export async function readAdminSession(contextSpec: AmplifyContext): Promise<AdminSession | null> {
  try {
    const tokens = await withThrottleRetry(() => contextSpec.getTokens({}))
    const payload = tokens?.idToken?.payload
    const groups = payload?.['cognito:groups']
    if (!payload || !Array.isArray(groups) || !groups.includes(ADMIN_GROUP)) return null
    return { sub: String(payload.sub), email: String(payload.email ?? '') }
  } catch {
    return null
  }
}
