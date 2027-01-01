import { Color, SRGBColorSpace } from 'three'

const STEPS = 1024

/** Enough heights to find the range. Sorting all of them takes much longer. */
const SAMPLES = 100_000
/** The share of points left out at each end. */
const OUTLIERS = 0.01

/**
 * The heights that get the end colours. Without the highest and lowest 1% of the points, or
 * a shaft or a stray point would leave only a few colours for the tunnel.
 */
export function heightRange(positions: Float32Array): [number, number] {
  const count = positions.length / 3
  const heights = new Float32Array(Math.min(count, SAMPLES))
  for (let i = 0; i < heights.length; i++) {
    heights[i] = positions[Math.floor((i * count) / heights.length) * 3 + 2]
  }
  heights.sort()
  const cut = Math.floor(heights.length * OUTLIERS)
  return [heights[cut], heights[heights.length - 1 - cut]]
}

/** Blend in sRGB, as a CSS gradient does, then store linear values, as three expects. */
function rampTable(ramp: string[]) {
  const stops = ramp.map((css) => new Color(css).getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace))
  const table = new Float32Array(STEPS * 3)
  const colour = new Color()
  for (let i = 0; i < STEPS; i++) {
    const at = (i / (STEPS - 1)) * (stops.length - 1)
    const from = Math.min(Math.floor(at), stops.length - 2)
    const mix = (key: 'r' | 'g' | 'b') =>
      stops[from][key] + (stops[from + 1][key] - stops[from][key]) * (at - from)
    colour.setRGB(mix('r'), mix('g'), mix('b'), SRGBColorSpace).toArray(table, i * 3)
  }
  return table
}

/** Write one linear colour per point to `out`. `ramp` is CSS colours, low to high. */
export function colourByHeight(
  positions: Float32Array,
  [low, high]: [number, number],
  ramp: string[],
  out: Float32Array,
) {
  const table = rampTable(ramp)
  const scale = (STEPS - 1) / (high - low || 1)
  for (let i = 0; i < positions.length; i += 3) {
    const step = Math.round((positions[i + 2] - low) * scale)
    const at = Math.max(0, Math.min(STEPS - 1, step)) * 3
    out[i] = table[at]
    out[i + 1] = table[at + 1]
    out[i + 2] = table[at + 2]
  }
}
