import { afterEach, expect, it, vi } from 'vitest'
import { newId } from './id'

afterEach(() => vi.unstubAllGlobals())

it.each([true, false])('makes a new UUID each time (crypto.randomUUID: %s)', (hasUuid) => {
  // Browsers leave randomUUID out on plain http, and old ones do not have it.
  if (!hasUuid) {
    const getRandomValues = crypto.getRandomValues.bind(crypto)
    vi.stubGlobal('crypto', { getRandomValues })
  }
  const ids = Array.from({ length: 50 }, newId)
  for (const id of ids)
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  expect(new Set(ids).size).toBe(50)
})
