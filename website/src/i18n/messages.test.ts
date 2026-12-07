import { describe, expect, it } from 'vitest'
import en from '../../messages/en.json'
import tr from '../../messages/tr.json'

interface Tree {
  [key: string]: string | Tree
}

/** Every message as `Namespace.key: text`. */
function flatten(tree: Tree, prefix = ''): Map<string, string> {
  const messages = new Map<string, string>()
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string') messages.set(path, value)
    else for (const [inner, text] of flatten(value, path)) messages.set(inner, text)
  }
  return messages
}

/** Names of a message's arguments; the branches of a plural are text, not arguments. */
function argumentsOf(text: string): string[] {
  const names = text.matchAll(/(?<!(?:zero|one|two|few|many|other|=\d+)\s*)\{\s*(\w+)\s*[,}]/g)
  return [...new Set([...names].map((match) => match[1]!))].sort()
}

describe('messages', () => {
  const turkish = flatten(tr)
  const english = flatten(en)

  it('have the same keys in Turkish and English', () => {
    expect([...english.keys()].sort()).toEqual([...turkish.keys()].sort())
  })

  it('have text for every key, and agree on the names of their arguments', () => {
    for (const [key, text] of turkish) {
      expect(text.trim(), key).not.toBe('')
      expect(english.get(key)?.trim(), key).not.toBe('')
      // A language may leave an argument out (Turkish needs no plural for "3 görüntüleme"), but
      // every name it uses must be one the other language uses too.
      const [a, b] = [argumentsOf(text), argumentsOf(english.get(key) ?? '')]
      const within = (x: string[], y: string[]) => x.every((name) => y.includes(name))
      expect(within(a, b) || within(b, a), `${key}: ${a} vs ${b}`).toBe(true)
    }
  })
})
