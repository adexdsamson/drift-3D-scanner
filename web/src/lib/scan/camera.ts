import type { CameraPose, Vec3 } from '@/types/scan'

/** Yaw, pitch and distance about a target, then the target's x, y and z. Z is up. */
type Orbit = [yaw: number, pitch: number, distance: number, x: number, y: number, z: number]

/** Just short of straight up, where the camera would flip over. */
const MAX_PITCH = 1.5
/** A spring with no overshoot that settles in about half a second. */
const SPRING = (2 * Math.PI) / 0.5
const SETTLED = 0.0005

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v))

function toOrbit({ position, target }: CameraPose): Orbit {
  const [x, y, z] = position.map((v, i) => v - target[i])
  const flat = Math.hypot(x, y)
  return [Math.atan2(y, x), Math.atan2(z, flat), Math.hypot(flat, z), ...target]
}

function toPose([yaw, pitch, distance, x, y, z]: Orbit): CameraPose {
  const flat = Math.cos(pitch) * distance
  return {
    position: [x + Math.cos(yaw) * flat, y + Math.sin(yaw) * flat, z + Math.sin(pitch) * distance],
    target: [x, y, z],
  }
}

export function orbitBy(pose: CameraPose, yaw: number, pitch: number): CameraPose {
  const orbit = toOrbit(pose)
  orbit[0] += yaw
  orbit[1] = clamp(orbit[1] + pitch, -MAX_PITCH, MAX_PITCH)
  return toPose(orbit)
}

export function zoomBy(pose: CameraPose, factor: number, [near, far]: [number, number]): CameraPose {
  const orbit = toOrbit(pose)
  orbit[2] = clamp(orbit[2] * factor, near, far)
  return toPose(orbit)
}

export type Flight = {
  pose: CameraPose
  done: boolean
  to: CameraPose
  /** How far each part of the orbit still has to go, and how fast it moves. */
  left: number[]
  speed: number[]
}

/** Pass the flight it replaces, if any, so the camera does not stop first. */
export function startFlight(from: CameraPose, to: CameraPose, replaces?: Flight): Flight {
  const goal = toOrbit(to)
  const left = toOrbit(from).map((v, i) => v - goal[i])
  left[0] = Math.atan2(Math.sin(left[0]), Math.cos(left[0])) // the short way round
  return { pose: from, done: false, to, left, speed: replaces?.speed ?? left.map(() => 0) }
}

export function stepFlight({ to, left, speed }: Flight, seconds: number): Flight {
  // The exact solution, so a slow frame rate can't make it unstable.
  const decay = Math.exp(-SPRING * seconds)
  const push = left.map((d, i) => speed[i] + SPRING * d)
  const nextLeft = left.map((d, i) => (d + push[i] * seconds) * decay)
  const nextSpeed = speed.map((v, i) => (v - SPRING * push[i] * seconds) * decay)

  const goal = toOrbit(to)
  const done = nextLeft.every((d, i) => {
    const size = i < 2 ? 1 : goal[2] // angles in radians, lengths against the distance
    return Math.abs(d) + Math.abs(nextSpeed[i]) / SPRING < SETTLED * size
  })
  const pose = done ? to : toPose(goal.map((v, i) => v + nextLeft[i]) as Orbit)
  return { pose, done, to, left: nextLeft, speed: nextSpeed }
}

/** A spin loses 96% of its speed each second. */
const FRICTION = -Math.log(0.04)
/** In radians a second. */
const STOPPED = 0.03

export type Spin = { pose: CameraPose; done: boolean; speed: [yaw: number, pitch: number] }

/** Speeds are in radians a second. */
export function startSpin(pose: CameraPose, yaw: number, pitch: number): Spin {
  return { pose, done: false, speed: [yaw, pitch] }
}

export function stepSpin({ pose, speed: [yaw, pitch] }: Spin, seconds: number): Spin {
  const kept = Math.exp(-FRICTION * seconds)
  const travel = (1 - kept) / FRICTION
  return {
    pose: orbitBy(pose, yaw * travel, pitch * travel),
    done: Math.hypot(yaw, pitch) * kept < STOPPED,
    speed: [yaw * kept, pitch * kept],
  }
}

/** From above and to one side. */
const HOME_DIRECTION = toPose([-2.16, 0.5, 1, 0, 0, 0]).position
const HOME_MARGIN = 1.05

/**
 * The closest view from the home direction that shows a whole box centred on 0,0,0.
 * `half` is half its size. `tanX` and `tanY` are the tangents of half the field of view.
 */
export function homePose(half: Vec3, tanX: number, tanY: number): CameraPose {
  const [x, y, z] = HOME_DIRECTION
  const flat = Math.hypot(x, y)
  const right = [-y / flat, x / flat, 0]
  const up = [(-x * z) / flat, (-y * z) / flat, flat]
  let distance = 0
  for (let i = 0; i < 8; i++) {
    const corner = half.map((h, axis) => ((i >> axis) & 1 ? h : -h))
    const along = (axis: number[]) => axis.reduce((sum, v, k) => sum + v * corner[k], 0)
    const needed = Math.max(Math.abs(along(right)) / tanX, Math.abs(along(up)) / tanY)
    distance = Math.max(distance, along(HOME_DIRECTION) + needed)
  }
  distance = distance * HOME_MARGIN || 1
  return { position: [x * distance, y * distance, z * distance], target: [0, 0, 0] }
}

/**
 * How near to and how far from its target the camera can go, for a scan of this radius. In
 * metres for the near one, because people look at the same rock in a 1 km scan as in a small one.
 */
export function zoomLimits(radius: number): [near: number, far: number] {
  return [Math.min(radius * 0.02, 0.5), radius * 8]
}

/**
 * Nothing closer than this is drawn. It follows the distance to the target: small when close, so
 * that the rock stays, and larger from far away, or depth would be too coarse to sort the points.
 */
export function nearPlane(distance: number) {
  return Math.min(distance / 1000, 0.5)
}
