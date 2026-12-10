/**
 * The YouTube API key from the function's environment, or null when there is none. Amplify puts
 * a secret's value there when the function starts, and again about a minute later on a warm
 * function; until the secret exists, the variable holds Amplify's placeholder, which is no key.
 */
export function youtubeKey(env: Record<string, string | undefined>): string | null {
  const value = env.YOUTUBE_API_KEY?.trim()
  // A key is one printable word; the placeholder is a sentence in angle brackets.
  return value && /^[\x21-\x7e]+$/.test(value) && !value.startsWith('<') ? value : null
}
