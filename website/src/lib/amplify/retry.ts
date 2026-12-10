function isThrottle(error: unknown): boolean {
  const e = error as { name?: string; message?: string } | null
  return (
    !!e &&
    (e.name === 'TooManyRequestsException' ||
      e.name === 'ThrottlingException' ||
      /rate exceeded|throttl|too many requests/i.test(e.message ?? ''))
  )
}

/** Retries throttled calls with exponential backoff and jitter (4 attempts). */
export async function withThrottleRetry<T>(operation: () => Promise<T>, attempts = 4): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await operation()
    } catch (error) {
      if (attempt >= attempts || !isThrottle(error)) throw error
      const delay = 250 * 2 ** (attempt - 1) + Math.random() * 150
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
}
