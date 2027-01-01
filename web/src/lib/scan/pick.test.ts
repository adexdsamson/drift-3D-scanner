import { PerspectiveCamera } from 'three'
import { describe, expect, it } from 'vitest'
import type { CameraPose } from '@/types/scan'
import { clickOf, flickSpeed, movePress, nearestPoint, startPress } from './pick'

const view: CameraPose = { position: [10, 0, 0], target: [0, 0, 0] }
const pressAt = (x: number, y: number) => startPress(1, x, y, 0, view)

describe('press', () => {
  const press = (...moves: [number, number][]) =>
    moves.reduce((p, [x, y], i) => movePress(p, x, y, (i + 1) * 10), pressAt(100, 100))

  it('is a click where it started, in the view it started in, when it stays within 6px', () => {
    expect(clickOf(press(), 1)).toEqual({ at: [100, 100], view })
    expect(clickOf(press([103, 104]), 1)).toEqual({ at: [100, 100], view })
  })

  it('is a rotate from 6px on', () => {
    expect(clickOf(press([106, 100]), 1)).toBeNull()
  })

  it('stays a rotate when the pointer comes back', () => {
    expect(clickOf(press([150, 100], [100, 100]), 1)).toBeNull()
  })

  it('ignores the release of another finger', () => {
    expect(clickOf(press(), 2)).toBeNull()
  })
})

describe('flick', () => {
  const drag = movePress(pressAt(100, 100), 120, 90, 20)

  it('has the speed of the last move, in pixels a second', () => {
    expect(flickSpeed(drag, 25)).toEqual([1000, -500])
  })

  it('is nothing when the pointer rests before it lets go', () => {
    expect(flickSpeed(drag, 200)).toBeNull()
  })

  it('is nothing for a click', () => {
    expect(flickSpeed(movePress(pressAt(100, 100), 103, 100, 10), 12)).toBeNull()
  })
})

describe('nearestPoint', () => {
  const canvas = { width: 800, height: 600 }
  // At the centre, 10 m away, 1 m covers 30px.
  const camera = new PerspectiveCamera(90, canvas.width / canvas.height, 0.1, 100)
  camera.position.set(0, 0, 10)
  camera.updateMatrixWorld()
  const matrix = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements
  const pick = (points: number[][], x: number, y: number, reaches = [4, 14]) =>
    nearestPoint(new Float32Array(points.flat()), matrix, canvas, x, y, reaches)

  it('finds the point under the pointer', () => {
    expect(pick([[0, 0, 0], [1, 1, 0], [-1, 1, 0]], 430, 270)).toBe(1)
  })

  it('prefers the surface in front to one seen through a gap in it', () => {
    expect(pick([[0, 0, -5], [0.1, 0, 0]], 400, 300)).toBe(1)
  })

  it('prefers the closer of two neighbours on one surface', () => {
    expect(pick([[0.1, 0, 0.01], [0, 0, 0]], 400, 300)).toBe(1)
  })

  it('only looks further out when nothing is close', () => {
    expect(pick([[0.15, 0, 5], [0, 0, 0]], 400, 300)).toBe(1)
    expect(pick([[0.3, 0, 0]], 400, 300)).toBe(0)
  })

  it('finds nothing in empty space', () => {
    expect(pick([[3, 0, 0]], 400, 300)).toBe(-1)
  })

  it('ignores points behind the camera', () => {
    expect(pick([[0, 0, 20]], 400, 300)).toBe(-1)
  })
})
