import { PerspectiveCamera } from 'three'
import { describe, expect, it } from 'vitest'
import { flickSpeed, isClick, movePress, nearestPoint, startPress } from './pick'

describe('press', () => {
  const press = (...moves: [number, number][]) =>
    moves.reduce((p, [x, y], i) => movePress(p, x, y, (i + 1) * 10), startPress(1, 100, 100, 0))

  it('is a click when the pointer stays within 6px', () => {
    expect(isClick(press(), 1)).toBe(true)
    expect(isClick(press([103, 104]), 1)).toBe(true)
  })

  it('is a rotate from 6px on', () => {
    expect(isClick(press([106, 100]), 1)).toBe(false)
  })

  it('stays a rotate when the pointer comes back', () => {
    expect(isClick(press([150, 100], [100, 100]), 1)).toBe(false)
  })

  it('ignores the release of another finger', () => {
    expect(isClick(press(), 2)).toBe(false)
  })
})

describe('flick', () => {
  const drag = movePress(startPress(1, 100, 100, 0), 120, 90, 20)

  it('has the speed of the last move, in pixels a second', () => {
    expect(flickSpeed(drag, 25)).toEqual([1000, -500])
  })

  it('is nothing when the pointer rests before it lets go', () => {
    expect(flickSpeed(drag, 200)).toBeNull()
  })

  it('is nothing for a click', () => {
    expect(flickSpeed(movePress(startPress(1, 100, 100, 0), 103, 100, 10), 12)).toBeNull()
  })
})

describe('nearestPoint', () => {
  const view = { width: 800, height: 600 }
  // At the centre, 10 m away, 1 m covers 30px.
  const camera = new PerspectiveCamera(90, view.width / view.height, 0.1, 100)
  camera.position.set(0, 0, 10)
  camera.updateMatrixWorld()
  const matrix = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements
  const pick = (points: number[][], x: number, y: number, reaches = [4, 14]) =>
    nearestPoint(new Float32Array(points.flat()), matrix, view, x, y, reaches)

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
