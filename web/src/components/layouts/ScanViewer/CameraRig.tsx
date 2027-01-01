import { useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react'
import type { ComponentRef, Ref } from 'react'
import { OrbitControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { Matrix4, PerspectiveCamera } from 'three'
import { prefersReducedMotion } from '@/lib/motion'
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
  type Flight,
  type Spin,
} from '@/lib/scan/camera'
import { nearestPoint } from '@/lib/scan/pick'
import type { CameraPose, Scan, Vec3 } from '@/types/scan'

/** Everything here is in scene coordinates. Pixels are from the canvas's top left. */
export type Rig = {
  pose: () => CameraPose
  flyTo: (pose: CameraPose) => void
  flyHome: () => void
  cutTo: (pose: CameraPose) => void
  /** Cut to the home view. */
  goHome: () => void
  /** Keep turning after a drag. `speed` is the pointer's, in pixels a second. */
  flick: (speed: [x: number, y: number]) => void
  /** Stop flying or spinning. */
  stop: () => void
  orbit: (yaw: number, pitch: number) => void
  zoom: (factor: number) => void
  pick: (x: number, y: number, reaches: number[]) => Vec3 | null
  /** The middle of the part that nothing covers. */
  centre: () => [x: number, y: number]
}

type Props = {
  scan: Scan
  /** What takes the pointer for the camera. */
  element?: HTMLElement
  insetRight: number
  insetBottom: number
  ref: Ref<Rig>
}

/** Half the size of the scan, which is centred on 0,0,0. */
function halfSize({ positions }: Scan): Vec3 {
  const half: Vec3 = [0, 0, 0]
  for (let i = 0; i < positions.length; i++) {
    half[i % 3] = Math.max(half[i % 3], Math.abs(positions[i]))
  }
  return half
}

export function CameraRig({ scan, element, insetRight, insetBottom, ref }: Props) {
  const get = useThree((state) => state.get)
  const invalidate = useThree((state) => state.invalidate)
  const size = useThree((state) => state.size)
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null)
  const motion = useRef<{ flight: Flight } | { spin: Spin } | null>(null)
  const justStarted = useRef(false)
  // A ref, so that opening a panel does not make a new rig and go home.
  const insets = useRef({ right: insetRight, bottom: insetBottom })

  const half = useMemo(() => halfSize(scan), [scan])
  const radius = Math.hypot(...half) || 1
  const [near, far] = zoomLimits(radius)

  // Move the picture's centre so that a panel does not hide what was picked.
  useLayoutEffect(() => {
    insets.current = { right: insetRight, bottom: insetBottom }
    const camera = get().camera as PerspectiveCamera
    const { width, height } = size
    camera.far = radius * 20
    camera.setViewOffset(width, height, insetRight / 2, insetBottom / 2, width, height)
    invalidate()
  }, [get, invalidate, size, insetRight, insetBottom, radius])

  const place = useCallback(
    ({ position, target }: CameraPose) => {
      get().camera.position.set(...position)
      controls.current!.target.set(...target)
      controls.current!.update()
      invalidate()
    },
    [get, invalidate],
  )

  const rig = useMemo<Rig>(() => {
    const pose = (): CameraPose => ({
      position: get().camera.position.toArray(),
      target: controls.current!.target.toArray(),
    })
    const start = (next: typeof motion.current) => {
      motion.current = next
      justStarted.current = true
      invalidate()
    }
    const flyTo = (to: CameraPose) => {
      const current = motion.current
      motion.current = null
      if (prefersReducedMotion()) return place(to)
      const replaces = current && 'flight' in current ? current.flight : undefined
      start({ flight: startFlight(pose(), to, replaces) })
    }
    const home = () => {
      const { camera, size } = get()
      const tan = Math.tan(((camera as PerspectiveCamera).fov * Math.PI) / 360)
      const width = Math.max(size.width - insets.current.right, 1)
      const height = Math.max(size.height - insets.current.bottom, 1)
      return homePose(half, (tan * width) / size.height, (tan * height) / size.height)
    }
    const cutTo = (to: CameraPose) => {
      motion.current = null
      place(to)
    }
    return {
      pose,
      stop: () => (motion.current = null),
      flyTo,
      cutTo,
      flick: ([x, y]) => {
        if (prefersReducedMotion()) return
        // The same pixels to radians as OrbitControls, at half the speed.
        const radians = Math.PI / get().size.height
        start({ spin: startSpin(pose(), -x * radians, y * radians) })
      },
      flyHome: () => flyTo(home()),
      goHome: () => cutTo(home()),
      orbit: (yaw, pitch) => cutTo(orbitBy(pose(), yaw, pitch)),
      zoom: (factor) => cutTo(zoomBy(pose(), factor, [near, far])),
      pick: (x, y, reaches) => {
        const { camera, size } = get()
        camera.updateMatrixWorld()
        const matrix = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        const i = nearestPoint(scan.positions, matrix.elements, size, x, y, reaches) * 3
        return i < 0 ? null : [scan.positions[i], scan.positions[i + 1], scan.positions[i + 2]]
      },
      centre: () => {
        const { width, height } = get().size
        return [(width - insets.current.right) / 2, (height - insets.current.bottom) / 2]
      },
    }
  }, [get, invalidate, place, half, near, far, scan])
  useImperativeHandle(ref, () => rig, [rig])

  // Start, and start again for another scan, with all of it in view.
  useLayoutEffect(() => rig.goHome(), [rig])

  useFrame((_, delta) => {
    const current = motion.current
    if (!current) return
    // After a rest, `delta` is the length of the rest.
    const seconds = justStarted.current ? 1 / 60 : delta
    justStarted.current = false
    const next =
      'flight' in current ? stepFlight(current.flight, seconds) : stepSpin(current.spin, seconds)
    if (next.done) motion.current = null
    else motion.current = 'left' in next ? { flight: next } : { spin: next }
    place(next.pose)
  })

  // After the camera has moved, and before the marks use it.
  useFrame(({ camera }) => {
    const near = nearPlane(controls.current!.getDistance())
    if ((camera as PerspectiveCamera).near === near) return
    ;(camera as PerspectiveCamera).near = near
    camera.updateProjectionMatrix()
  })

  return (
    <OrbitControls
      ref={controls}
      domElement={element}
      makeDefault
      enableDamping={false}
      minDistance={near}
      maxDistance={far}
    />
  )
}
