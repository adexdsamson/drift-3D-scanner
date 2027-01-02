import { use, useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { invalidate, useFrame } from '@react-three/fiber'
import { Vector3, type Camera } from 'three'
import { toScene } from '@/lib/scan/recentre'
import type { Vec3 } from '@/types/scan'
import { MarksContext, type Marks } from './marks'

/**
 * Keeps its children over a point of the scan, in file coordinates. Goes inside ScanView.
 *
 * drei's Html does this with a React root for each element, and in StrictMode a root that is
 * there from the start loses its content.
 */
export function ScanMark({ point, children }: { point: Vec3; children: ReactNode }) {
  const marks = use(MarksContext)
  const element = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const mark = element.current!
    marks?.set(mark, point)
    invalidate()
    return () => void marks?.delete(mark)
  }, [marks, point])

  // The chosen mark goes on top of its neighbours, and the one with the keyboard's focus on that.
  return (
    <div ref={element} className="invisible absolute top-0 left-0 has-[[aria-pressed=true]]:z-3000000! has-focus-visible:z-3000001!">
      <div className="-translate-1/2">{children}</div>
    </div>
  )
}

const spot = new Vector3()

type Size = { width: number; height: number }
/** Pixels covered by panels. */
type Insets = { insetRight: number; insetBottom: number }

function place(
  { style }: HTMLElement,
  point: Vec3,
  camera: Camera,
  { width, height }: Size,
  { insetRight, insetBottom }: Insets,
) {
  const { x, y, z } = spot.set(...point).project(camera)
  const left = ((1 + x) / 2) * width
  const top = ((1 - y) / 2) * height
  // A mark out of view must not take focus, which would scroll the scan out of place. Nor must
  // one under a panel, where nobody can see it.
  const inView =
    left >= 0 && left <= width - insetRight && top >= 0 && top <= height - insetBottom && z <= 1
  style.visibility = inView ? 'visible' : 'hidden'
  if (!inView) return
  style.transform = `translate(${left}px, ${top}px)`
  style.zIndex = String(Math.round((1 - z) * 1e6)) // the nearest on top
}

/** Moves the marks when the view moves. Goes in the canvas, after the camera. */
export function PlaceMarks({
  marks,
  offset,
  ...insets
}: { marks: Marks; offset: Vec3 } & Insets) {
  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld()
    marks.forEach((point, mark) => place(mark, toScene(point, offset), camera, size, insets))
  })
  return null
}
