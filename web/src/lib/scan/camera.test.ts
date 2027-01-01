import { PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import type { CameraPose, Vec3 } from '@/types/scan'
import {
  homePose,
  nearPlane,
  orbitBy,
  startFlight,
  startSpin,
  stepFlight,
  stepSpin,
  zoomBy,
  zoomLimits,
} from './camera'

const pose = (position: Vec3, target: Vec3 = [0, 0, 0]): CameraPose => ({ position, target })
const distance = (p: CameraPose) => Math.hypot(...p.position.map((v, i) => v - p.target[i]))

function expectPose(actual: CameraPose, expected: CameraPose) {
  for (const key of ['position', 'target'] as const)
    actual[key].forEach((v, i) => expect(v).toBeCloseTo(expected[key][i], 6))
}

describe('keyboard moves', () => {
  it('rotates about the target and keeps the distance', () => {
    expectPose(orbitBy(pose([11, 2, 3], [1, 2, 3]), Math.PI / 2, 0), pose([1, 12, 3], [1, 2, 3]))
  })

  it('raises the camera but never goes over the top', () => {
    const top = orbitBy(pose([10, 0, 0]), 0, 9)
    expect(top.position[2]).toBeGreaterThan(9.9)
    expect(top.position[0]).toBeGreaterThan(0)
  })

  it('zooms towards the target, within limits', () => {
    expectPose(zoomBy(pose([10, 0, 0]), 0.5, [1, 20]), pose([5, 0, 0]))
    expect(distance(zoomBy(pose([10, 0, 0]), 0.01, [1, 20]))).toBeCloseTo(1)
    expect(distance(zoomBy(pose([10, 0, 0]), 9, [1, 20]))).toBeCloseTo(20)
  })
})

describe('flight', () => {
  const from = pose([10, 0, 0])
  const to = pose([0, 24, 5], [0, 4, 5])

  function fly(seconds: number, fps: number) {
    let flight = startFlight(from, to)
    for (let i = 0; i < seconds * fps; i++) flight = stepFlight(flight, 1 / fps)
    return flight
  }

  it('starts where the camera is and ends exactly on the pose', () => {
    expectPose(startFlight(from, to).pose, from)
    const end = fly(1.5, 60)
    expect(end.done).toBe(true)
    expect(end.pose).toEqual(to)
  })

  it('is mostly there after half a second, at any frame rate', () => {
    const slow = fly(0.5, 10)
    expect(slow.done).toBe(false)
    expect(slow.pose.target[1]).toBeGreaterThan(3.8)
    expectPose(slow.pose, fly(0.5, 120).pose)
  })

  it('never overshoots', () => {
    let flight = startFlight(from, to)
    for (let last = 0; !flight.done; last = flight.pose.target[1]) {
      flight = stepFlight(flight, 1 / 60)
      expect(flight.pose.target[1]).toBeGreaterThanOrEqual(last)
      expect(flight.pose.target[1]).toBeLessThanOrEqual(4)
    }
  })

  it('goes round the target the short way, not through it', () => {
    const west = (y: number) => pose([-10, y, 0])
    let flight = startFlight(west(1), west(-1))
    while (!flight.done) {
      flight = stepFlight(flight, 1 / 60)
      expect(flight.pose.position[0]).toBeLessThan(-9)
    }
  })

  it('keeps its speed when it is sent somewhere else on the way', () => {
    const moving = fly(0.1, 60)
    const next = startFlight(moving.pose, pose([10, 0, 0], [0, 9, 0]), moving)
    const still = startFlight(moving.pose, pose([10, 0, 0], [0, 9, 0]))
    const travelled = (f: typeof next) => stepFlight(f, 1 / 60).pose.target[1] - moving.pose.target[1]
    expect(travelled(next)).toBeGreaterThan(travelled(still) * 2)
  })
})

describe('spin after a flick', () => {
  const yaw = (p: CameraPose) => Math.atan2(p.position[1], p.position[0])

  function coast(seconds: number, fps: number) {
    let spin = startSpin(pose([10, 0, 0]), 2, 0)
    for (let i = 0; i < seconds * fps; i++) spin = stepSpin(spin, 1 / fps)
    return spin
  }

  it('slows down and then stops', () => {
    const first = yaw(coast(0.2, 60).pose)
    expect(first).toBeGreaterThan(0)
    expect(yaw(coast(0.4, 60).pose) - first).toBeLessThan(first)
    expect(coast(1, 60).done).toBe(false)
    expect(coast(2, 60).done).toBe(true)
  })

  it('goes as far at any frame rate', () => {
    expect(yaw(coast(0.5, 10).pose)).toBeCloseTo(yaw(coast(0.5, 120).pose), 6)
  })
})

it.each([
  ['a wide window', 1.6, 1],
  ['a phone', 0.5, 1],
  ['a window with a panel below', 1.6, 0.5],
])('fits the whole scan in %s', (_, x, y) => {
  const half: Vec3 = [22, 6, 3]
  const tan = Math.tan((25 * Math.PI) / 180)
  const home = homePose(half, tan * x, tan * y)
  const camera = new PerspectiveCamera(50, 1, 0.1, 1000)
  camera.up.set(0, 0, 1)
  camera.position.set(...home.position)
  camera.lookAt(...home.target)
  camera.updateMatrixWorld()
  let widest = 0
  for (let i = 0; i < 8; i++) {
    const corner = new Vector3(...half.map((h, axis) => ((i >> axis) & 1 ? h : -h)))
    corner.project(camera)
    widest = Math.max(widest, Math.abs(corner.x) / x, Math.abs(corner.y) / y)
  }
  expect(widest).toBeLessThanOrEqual(1)
  expect(widest).toBeGreaterThan(0.85)
})

describe('limits', () => {
  it('lets you get as close to the rock in a 1 km scan as in a small one', () => {
    expect(zoomLimits(500)[0]).toBeLessThanOrEqual(0.5)
    expect(zoomLimits(5)[0]).toBeCloseTo(0.1)
  })

  it.each([0.05, 5, 500, 50_000])('can show all of a scan with a radius of %d m', (radius) => {
    const [near, far] = zoomLimits(radius)
    const tan = Math.tan((25 * Math.PI) / 180)
    const home = distance(homePose([radius, 0, 0], tan * 0.5, tan))
    expect(home).toBeGreaterThan(near)
    expect(home).toBeLessThan(far)
  })

  it('draws rock at arm’s length when close, and never hides more than half a metre', () => {
    expect(nearPlane(0.5)).toBeLessThan(0.01)
    expect(nearPlane(100_000)).toBe(0.5)
  })
})
