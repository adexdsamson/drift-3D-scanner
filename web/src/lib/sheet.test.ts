import { expect, it } from 'vitest'
import { restsOpen } from './sheet'

it('rests at the nearer end when it is let go slowly', () => {
  expect(restsOpen(150, 0, 400)).toBe(true)
  expect(restsOpen(250, 0, 400)).toBe(false)
})

it('follows a flick, whatever the distance', () => {
  expect(restsOpen(380, -1.5, 400)).toBe(true)
  expect(restsOpen(20, 1.5, 400)).toBe(false)
  expect(restsOpen(80, 0.8, 452)).toBe(false) // as measured in the browser
})
