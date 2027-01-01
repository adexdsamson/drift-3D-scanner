import type { CameraPose } from '@/types/scan'

/** A press that moves this far is a rotate, even if it comes back. */
const DRAG_PX = 6

/** How much further away a point seems for each pixel between it and the pointer. */
const DEPTH_PER_PX = 0.02

/** A pointer that rests this long before it lets go did not flick. */
const FLICK_MS = 60

export type Press = {
  pointerId: number
  /** Where it started. */
  from: [x: number, y: number]
  dragged: boolean
  last: [x: number, y: number]
  /** When it last moved, in milliseconds. */
  time: number
  /** In pixels a second. */
  speed: [x: number, y: number]
  /** The camera when it started. */
  view: CameraPose
}

export function startPress(
  pointerId: number,
  x: number,
  y: number,
  time: number,
  view: CameraPose,
): Press {
  return { pointerId, from: [x, y], dragged: false, last: [x, y], time, speed: [0, 0], view }
}

export function movePress(press: Press, x: number, y: number, time: number): Press {
  const dragged = press.dragged || Math.hypot(x - press.from[0], y - press.from[1]) >= DRAG_PX
  // Two events can share a time, so don't divide by less than a frame of a fast screen.
  const seconds = Math.max(8, time - press.time) / 1000
  const speed: Press['speed'] = [(x - press.last[0]) / seconds, (y - press.last[1]) / seconds]
  return { ...press, dragged, last: [x, y], time, speed }
}

/**
 * Where to pick and in which view, or null if it was not a click. Both are from the start of
 * the press: the camera turns from the first pixel, so a shaky click would miss otherwise.
 */
export function clickOf({ pointerId, dragged, from, view }: Press, released: number) {
  return pointerId === released && !dragged ? { at: from, view } : null
}

/** The speed the pointer let go with, or null if it was not a flick. */
export function flickSpeed({ dragged, time, speed }: Press, now: number) {
  return dragged && now - time < FLICK_MS ? speed : null
}

/**
 * The index of the point seen at pixel `x`, `y`, or -1. `matrix` is projection times view,
 * column by column. Each of `reaches` is a distance in pixels, tried in turn until a point
 * is found. Within a reach the point in front wins, so a pick does not go through the small
 * gaps in a surface, unless another is much closer to the pointer.
 */
export function nearestPoint(
  positions: Float32Array,
  matrix: ArrayLike<number>,
  { width, height }: { width: number; height: number },
  x: number,
  y: number,
  reaches: number[],
) {
  const m = matrix
  const best = reaches.map(() => ({ index: -1, score: Infinity }))
  for (let i = 0; i < positions.length; i += 3) {
    const px = positions[i]
    const py = positions[i + 1]
    const pz = positions[i + 2]
    const depth = m[3] * px + m[7] * py + m[11] * pz + m[15]
    const clipZ = m[2] * px + m[6] * py + m[10] * pz + m[14]
    if (depth <= 0 || clipZ < -depth) continue // behind the camera or its near plane
    const clipX = m[0] * px + m[4] * py + m[8] * pz + m[12]
    const clipY = m[1] * px + m[5] * py + m[9] * pz + m[13]
    const dx = ((clipX / depth + 1) / 2) * width - x
    const dy = ((1 - clipY / depth) / 2) * height - y
    const away = Math.sqrt(dx * dx + dy * dy)
    const score = depth * (1 + away * DEPTH_PER_PX)
    for (let r = 0; r < reaches.length; r++) {
      if (away > reaches[r] || score >= best[r].score) continue
      best[r].index = i / 3
      best[r].score = score
    }
  }
  return best.find(({ index }) => index >= 0)?.index ?? -1
}
