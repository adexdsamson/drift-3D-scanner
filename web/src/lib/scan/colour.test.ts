import { Color } from 'three'
import { expect, it } from 'vitest'
import { colourByHeight, heightRange } from './colour'

const RAMP = ['#000000', '#ff0000', '#00ff00', '#0000ff']

/** What the renderer shows: vertex colours are linear, the screen is sRGB. */
function onScreen(colours: Float32Array, point: number) {
  return `#${new Color().fromArray(colours, point * 3).getHexString()}`
}

function colour(heights: number[], range: [number, number], ramp = RAMP) {
  const positions = new Float32Array(heights.flatMap((z) => [99, -99, z]))
  const out = new Float32Array(positions.length)
  colourByHeight(positions, range, ramp, out)
  return heights.map((_, i) => onScreen(out, i))
}

it('shows each ramp colour exactly at its stop', () => {
  expect(colour([-3, -1, 1, 3], [-3, 3])).toEqual(RAMP)
})

it('blends between stops as a CSS gradient does, so the legend matches', () => {
  const [half] = colour([0.5], [0, 3], ['#000000', '#ffffff', '#ffffff', '#ffffff'])
  expect(Math.abs(parseInt(half.slice(1, 3), 16) - 128)).toBeLessThanOrEqual(1)
})

it('keeps heights outside the range at the end colours', () => {
  expect(colour([-9, 9], [-3, 3])).toEqual([RAMP[0], RAMP[3]])
})

it('gives a flat scan one real colour', () => {
  expect(colour([2, 2], [2, 2])).toEqual([RAMP[0], RAMP[0]])
})

it('leaves the highest and lowest 1% out of the range, so a shaft does not squeeze the ramp', () => {
  const heights = Array.from({ length: 1000 }, (_, i) => i / 100)
  heights[3] = -500
  heights[500] = 900
  const [low, high] = heightRange(new Float32Array(heights.flatMap((z) => [0, 0, z])))
  expect(low).toBeCloseTo(0.1, 1)
  expect(high).toBeCloseTo(9.9, 1)
})

it('finds the lowest and highest point of a few', () => {
  expect(heightRange(new Float32Array([50, -50, 2, 0, 0, -1, 9, 9, 4]))).toEqual([-1, 4])
})
