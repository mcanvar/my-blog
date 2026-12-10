import rawOutputs from '@/amplify_outputs.json'

interface AmplifyOutputsShape {
  version: string
  auth?: Record<string, unknown>
  data?: { url?: string; aws_region?: string } & Record<string, unknown>
  storage?: { bucket_name?: string; aws_region?: string } & Record<string, unknown>
  custom?: { mediaBaseUrl?: string } & Record<string, unknown>
}

/** Generated per environment by Amplify; a placeholder `{ version }` before the first deploy. */
export const amplifyOutputs = rawOutputs as AmplifyOutputsShape

/**
 * The outputs without the identity pool, for clients that authenticate with the user pool's
 * tokens alone. With an identity pool configured, Amplify fetches AWS credentials from Cognito
 * Identity on every auth session read, even when nothing uses them, and Cognito throttles that.
 */
export const userPoolOutputs: AmplifyOutputsShape = (() => {
  if (!amplifyOutputs.auth) return amplifyOutputs
  const {
    identity_pool_id: _identityPool,
    unauthenticated_identities_enabled: _guests,
    ...auth
  } = amplifyOutputs.auth
  return { ...amplifyOutputs, auth }
})()

export const hasBackend = Boolean(amplifyOutputs.data?.url && amplifyOutputs.auth)

export const mediaBaseUrl: string | undefined = amplifyOutputs.custom?.mediaBaseUrl
