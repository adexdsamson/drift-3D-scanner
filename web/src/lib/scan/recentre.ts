import type { Vec3 } from '@/types/scan'

/** Further from 0,0,0 than this, in metres, it is not part of the scan. */
const FAR = 10_000

/**
 * Some scanners write 0,0,0 for "no return". At mine-grid coordinates one such point makes the
 * scan thousands of kilometres wide, which costs precision and puts the camera out there.
 */
export function dropUnset<Points extends { raw: Float64Array; colors?: Uint8Array }>(points: Points): Points {
  const { raw, colors } = points
  const isUnset = (i: number) => raw[i] === 0 && raw[i + 1] === 0 && raw[i + 2] === 0
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  let kept = 0
  for (let i = 0; i < raw.length; i += 3) {
    if (isUnset(i)) continue
    kept += 3
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], raw[i + axis])
      max[axis] = Math.max(max[axis], raw[i + axis])
    }
  }
  const isFar = min.some((low, axis) => low > FAR || max[axis] < -FAR)
  if (!kept || kept === raw.length || !isFar) return points
  const keep = (_: number, i: number) => !isUnset(i - (i % 3))
  return { ...points, raw: raw.filter(keep), colors: colors?.filter(keep) }
}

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
