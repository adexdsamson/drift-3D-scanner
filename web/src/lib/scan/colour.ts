import { Color, SRGBColorSpace } from 'three'

const STEPS = 1024

export function heightRange(positions: Float32Array): [number, number] {
  let low = Infinity
  let high = -Infinity
  for (let i = 2; i < positions.length; i += 3) {
    if (positions[i] < low) low = positions[i]
    if (positions[i] > high) high = positions[i]
  }
  return [low, high]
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
