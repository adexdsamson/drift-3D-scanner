import { describe, expect, it } from 'vitest'
import type { Vec3 } from '@/types/scan'
import { dropUnset, recentre, toFile, toScene } from './recentre'

it('keeps millimetres at mine-grid coordinates', () => {
  const r = recentre(new Float64Array([600000.001, 5100000.002, 300, 600010.001, 5100010.002, 310]))
  expect(r.positions[3] - r.positions[0]).toBeCloseTo(10, 3)
  expect(r.positions[0] + r.offset[0]).toBeCloseTo(600000.001, 3)
})

it('uses the centre of the bounding box, not the average', () => {
  const r = recentre(new Float64Array([0, 0, 0, 1, 1, 1, 10, 20, 30]))
  expect(r.offset).toEqual([5, 10, 15])
  expect([...r.positions.slice(0, 3)]).toEqual([-5, -10, -15])
})

it('returns a zero offset when there are no points', () => {
  const r = recentre(new Float64Array())
  expect(r.offset).toEqual([0, 0, 0])
  expect(r.positions).toHaveLength(0)
})

describe('a point at 0, 0, 0', () => {
  const far = [600000.001, 5100000.002, 300, 600010.001, 5100010.002, 310]

  it('is dropped when the rest is far from there', () => {
    const points = dropUnset({ raw: new Float64Array([0, 0, 0, ...far, 0, 0, 0]) })
    expect([...points.raw]).toEqual(far)
  })

  it('is kept when it is near the rest, or is all there is', () => {
    const near = { raw: new Float64Array([0, 0, 0, 5, 5, 5, 90, 90, 9]) }
    expect(dropUnset(near)).toBe(near)
    const zeros = { raw: new Float64Array(6) }
    expect(dropUnset(zeros)).toBe(zeros)
  })

  it('is kept when the scan is on both sides of it', () => {
    const around = { raw: new Float64Array([-50000, -50000, 0, 0, 0, 0, 50000, 50000, 9]) }
    expect(dropUnset(around)).toBe(around)
  })
})

it('converts between file and scene coordinates without losing millimetres', () => {
  const offset: Vec3 = [600000.5, 5100000.25, 300]
  const file = toFile([1.501, -2.25, 0.125], offset)
  file.forEach((v, i) => expect(v).toBeCloseTo([600002.001, 5099998, 300.125][i], 6))
  toScene(file, offset).forEach((v, i) => expect(v).toBeCloseTo([1.501, -2.25, 0.125][i], 6))
})
