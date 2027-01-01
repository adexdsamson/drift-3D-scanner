import { expect, it } from 'vitest'
import { when } from './when'

const now = new Date(2027, 0, 2, 0, 30)
const at = (...args: [number, number, number, number, number]) =>
  when(new Date(...args).toISOString(), now)

it('shows the hour today, then the day, then the date', () => {
  expect(at(2027, 0, 2, 0, 5)).toMatch(/05/)
  expect(at(2027, 0, 1, 23, 55)).toBe('Yesterday')
  expect(at(2027, 0, 1, 0, 0)).toBe('Yesterday')
  expect(at(2026, 11, 31, 23, 59)).toMatch(/31.*2026|2026.*31/)
  expect(when(new Date(2027, 0, 1).toISOString(), new Date(2027, 5, 1))).not.toMatch(/2027/)
})
