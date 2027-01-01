/**
 * Move points to around the centre of their bounding box. Float32 holds about
 * 7 digits, so mine-grid coordinates must be made small before they are converted.
 */
export function recentre(raw: Float64Array): {
  positions: Float32Array
  offset: [number, number, number]
} {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < raw.length; i++) {
    const axis = i % 3
    if (raw[i] < min[axis]) min[axis] = raw[i]
    if (raw[i] > max[axis]) max[axis] = raw[i]
  }
  const centre = (axis: number) => (min[axis] <= max[axis] ? (min[axis] + max[axis]) / 2 : 0)
  const offset: [number, number, number] = [centre(0), centre(1), centre(2)]

  const positions = new Float32Array(raw.length)
  for (let i = 0; i < raw.length; i++) positions[i] = raw[i] - offset[i % 3]
  return { positions, offset }
}
