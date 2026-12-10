/*
 * Caches held in this server process's memory. They live on globalThis, so every route bundle of
 * the process, and a Server Action that forgets entries, share one copy.
 */

interface Load {
  /** When the load began: what it returns was read at this time or later. */
  since: number
  value: Promise<unknown>
}

const shared = globalThis as typeof globalThis & { __blogProcessCache?: Map<string, Load> }

function loads(): Map<string, Load> {
  return (shared.__blogProcessCache ??= new Map())
}

/**
 * Keeps what `load` returns for each key for at most `seconds`, counted from when its load began.
 * Unlike the Next data cache, it never answers with an expired value: the first call after that
 * waits for a new load. Calls that come while a load runs share it, so a key costs one load at a
 * time and at most one per `seconds`. A load that fails is not kept.
 */
export function freshFor<K extends string, T>(
  name: string,
  seconds: number,
  load: (key: K) => Promise<T>
) {
  const id = (key: K) => `${name}:${key}`
  return {
    get(key: K): Promise<T> {
      const now = Date.now()
      const current = loads().get(id(key))
      if (current && now - current.since < seconds * 1000) return current.value as Promise<T>
      const started: Load = { since: now, value: load(key) }
      loads().set(id(key), started)
      started.value.catch(() => {
        if (loads().get(id(key)) === started) loads().delete(id(key))
      })
      return started.value as Promise<T>
    },
    /** The next call for each key loads anew (this process only). */
    forget(keys: readonly K[]) {
      for (const key of keys) loads().delete(id(key))
    },
  }
}

/** Calls for a key while a load for it runs share that load; the result is not kept. */
export function oneAtATime<K extends string, T>(name: string, load: (key: K) => Promise<T>) {
  return (key: K): Promise<T> => {
    const id = `${name}:${key}`
    const running = loads().get(id)
    if (running) return running.value as Promise<T>
    const started: Load = { since: Date.now(), value: load(key) }
    loads().set(id, started)
    const done = () => {
      if (loads().get(id) === started) loads().delete(id)
    }
    started.value.then(done, done)
    return started.value as Promise<T>
  }
}
