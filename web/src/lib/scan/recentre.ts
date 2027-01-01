import type { Vec3 } from '@/types/scan'

/**
 * Move points to around the centre of their bounding box. Float32 holds about
 * 7 digits, so mine-grid coordinates must be made small before they are converted.
 */
export function recentre(raw: Float64Array): {
  positions: Float32Array
  offset: Vec3
} {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < raw.length; i++) {
    const axis = i % 3
    if (raw[i] < min[axis]) min[axis] = raw[i]
    if (raw[i] > max[axis]) max[axis] = raw[i]
  }
  const centre = (axis: number) => (min[axis] <= max[axis] ? (min[axis] + max[axis]) / 2 : 0)
  const offset: Vec3 = [centre(0), centre(1), centre(2)]

  const positions = new Float32Array(raw.length)
  for (let i = 0; i < raw.length; i++) positions[i] = raw[i] - offset[i % 3]
  return { positions, offset }
}

/** Scene coordinates are the small, recentred ones. File coordinates are what people and the API see. */
export function toFile([x, y, z]: Vec3, offset: Vec3): Vec3 {
  return [x + offset[0], y + offset[1], z + offset[2]]
}

export function toScene([x, y, z]: Vec3, offset: Vec3): Vec3 {
  return [x - offset[0], y - offset[1], z - offset[2]]
}
