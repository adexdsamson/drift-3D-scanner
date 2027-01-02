import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type {
  KeyboardEvent,
  MouseEvent,
  PointerEvent,
  ReactNode,
  Ref,
  RefObject,
  SyntheticEvent,
  WheelEvent,
} from 'react'
import { Canvas } from '@react-three/fiber'
import { toFile, toScene } from '@/lib/scan/recentre'
import { clickOf, flickSpeed, movePress, startPress, type Press } from '@/lib/scan/pick'
import type { CameraPose, Scan, Vec3 } from '@/types/scan'
import { CameraRig, type Rig } from './CameraRig'
import { MarksContext, type Marks } from './marks'
import { PlaceMarks } from './ScanMark'
import { ScanPoints } from './ScanPoints'

export type ScanViewHandle = { resetView: () => void; focus: () => void }

type ScanViewProps = {
  scan: Scan
  /** In CSS pixels. */
  pointSize: number
  /** Called with a point of the scan and the current view. Leave out to turn picking off. */
  onPick?: (point: Vec3, camera: CameraPose) => void
  /** Flies the camera here each time it is a new object. */
  focus?: CameraPose | null
  /** Pixels covered by panels. The view is centred in what is left. */
  insetRight?: number
  insetBottom?: number
  /** Elements over the scan. Use ScanMark to keep one at a point, such as a pin. */
  children?: ReactNode
  ref?: Ref<ScanViewHandle>
}

const CLICK_REACH = [4, 14]
const CENTRE_REACH = [4, 14, 80]

const KEYS: Record<string, (rig: Rig) => void> = {
  ArrowLeft: (rig) => rig.orbit(-0.12, 0),
  ArrowRight: (rig) => rig.orbit(0.12, 0),
  ArrowUp: (rig) => rig.orbit(0, 0.1),
  ArrowDown: (rig) => rig.orbit(0, -0.1),
  '+': (rig) => rig.zoom(0.88),
  '=': (rig) => rig.zoom(0.88),
  '-': (rig) => rig.zoom(1 / 0.88),
  '0': (rig) => rig.goHome(),
}

const convert = (pose: CameraPose, to: typeof toFile, offset: Vec3): CameraPose => ({
  position: to(pose.position, offset),
  target: to(pose.target, offset),
})

/** React also sends what happens in a popup of a pin, which is not on the scan. */
const isElsewhere = ({ currentTarget, target }: SyntheticEvent) =>
  !currentTarget.contains(target as Node)

/** The 3D scan. Every position that goes in or out is in the file's coordinates. */
export function ScanView({
  scan,
  pointSize,
  onPick,
  focus = null,
  insetRight = 0,
  insetBottom = 0,
  children,
  ref,
}: ScanViewProps) {
  const rig = useRef<Rig>(null)
  const press = useRef<Press | null>(null)
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  const turned = useRef(false)
  const [marks] = useState<Marks>(() => new Map())
  const { offset } = scan

  /** The view changes in another way, so the release must not go back to where the press began. */
  const endPress = useCallback(() => {
    if (press.current) turned.current = true
    press.current = null
  }, [])
  useEffect(endPress, [endPress, scan, focus])

  useImperativeHandle(
    ref,
    () => ({
      resetView: () => {
        endPress()
        rig.current?.flyHome()
      },
      focus: () => root?.focus(),
    }),
    [root, endPress],
  )

  function pick(x: number, y: number, reaches: number[]) {
    const point = onPick && rig.current?.pick(x, y, reaches)
    if (point) onPick(toFile(point, offset), convert(rig.current!.pose(), toFile, offset))
  }

  function onPointerDown(event: PointerEvent) {
    if (isElsewhere(event)) return
    press.current = null
    if (!rig.current) return
    rig.current.stop()
    // A second finger makes it a zoom.
    turned.current = !event.isPrimary
    if (!event.isPrimary || event.button !== 0) return
    const { pointerId, clientX, clientY, timeStamp } = event
    press.current = startPress(pointerId, clientX, clientY, timeStamp, rig.current.pose())
    // To get the release outside the scan too. Not on this element, or a pin would get no click.
    ;(event.target as Element).setPointerCapture(pointerId)
  }

  function onPointerMove(event: PointerEvent) {
    if (press.current?.pointerId !== event.pointerId) return
    press.current = movePress(press.current, event.clientX, event.clientY, event.timeStamp)
    turned.current ||= press.current.dragged
  }

  function onPointerUp(event: PointerEvent) {
    const released = press.current
    if (released?.pointerId !== event.pointerId) return
    press.current = null
    const click = clickOf(released, event.pointerId)
    if (!click) {
      // With these keys the drag moved the view sideways instead.
      const panned = event.ctrlKey || event.metaKey || event.shiftKey
      const speed = flickSpeed(released, event.timeStamp)
      if (speed && !panned) rig.current?.flick(speed)
      return
    }
    rig.current?.cutTo(click.view)
    // A click on a mark belongs to the mark.
    if (!(event.target instanceof HTMLCanvasElement)) return
    const canvas = event.currentTarget.getBoundingClientRect()
    pick(click.at[0] - canvas.left, click.at[1] - canvas.top, CLICK_REACH)
  }

  /** A drag or a pinch that began on a pin also ends in a click on it. */
  function onClick(event: MouseEvent) {
    if (isElsewhere(event)) return
    const fromKeyboard = event.detail === 0
    if (turned.current && !fromKeyboard) event.stopPropagation()
  }

  function onWheel(event: WheelEvent) {
    if (isElsewhere(event)) return
    rig.current?.stop()
    press.current = null // or its click would undo the zoom
    turned.current = true
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.target !== event.currentTarget) return
    if (event.ctrlKey || event.metaKey || event.altKey || !rig.current) return
    if (event.key === 'Enter') {
      if (event.repeat) return
      endPress()
      rig.current.stop()
      pick(...rig.current.centre(), CENTRE_REACH)
    } else if (Object.hasOwn(KEYS, event.key)) {
      endPress()
      KEYS[event.key](rig.current)
    } else return
    event.preventDefault()
  }

  return (
    <div
      ref={setRoot}
      role="application"
      tabIndex={0}
      aria-label={`3D scan. Arrow keys rotate, plus and minus zoom, 0 resets the view${
        onPick ? ', Enter pins a comment at the centre' : ''
      }.`}
      className="group relative size-full cursor-grab touch-none overflow-hidden bg-viewport outline-none select-none active:cursor-grabbing"
      onPointerDownCapture={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (press.current = null)}
      onClickCapture={onClick}
      onWheelCapture={onWheel}
      onKeyDown={onKeyDown}
    >
      <Canvas frameloop="demand" camera={{ up: [0, 0, 1], fov: 50 }}>
        <ScanPoints scan={scan} pointSize={pointSize} />
        <CameraRig
          ref={rig}
          scan={scan}
          // Not the canvas, or a pin would block a zoom or a drag that starts on it.
          element={root ?? undefined}
          insetRight={insetRight}
          insetBottom={insetBottom}
        />
        <Focus rig={rig} focus={focus} offset={offset} />
        <PlaceMarks marks={marks} offset={offset} insetRight={insetRight} insetBottom={insetBottom} />
      </Canvas>
      {/* Only the marks that ask for it get the pointer. */}
      <div className="pointer-events-none absolute inset-0 isolate overflow-hidden">
        <MarksContext value={marks}>{children}</MarksContext>
      </div>
      {/* Over the canvas, which would hide an outline on the element itself. */}
      <div className="pointer-events-none absolute inset-0 hidden ring-[3px] ring-ring ring-inset group-focus-visible:block">
        {onPick && (
          <div
            className="absolute size-5 -translate-1/2 bg-[linear-gradient(var(--foreground),var(--foreground)),linear-gradient(var(--foreground),var(--foreground))] bg-[size:2px_100%,100%_2px] bg-center bg-no-repeat"
            style={{
              left: `calc(50% - ${insetRight / 2}px)`,
              top: `calc(50% - ${insetBottom / 2}px)`,
            }}
          />
        )}
      </div>
    </div>
  )
}

/** Inside the canvas, so that the first focus waits until the camera exists. */
function Focus({
  rig,
  focus,
  offset,
}: {
  rig: RefObject<Rig | null>
  focus: CameraPose | null
  offset: Vec3
}) {
  useEffect(() => {
    if (focus) rig.current?.flyTo(convert(focus, toScene, offset))
  }, [rig, focus, offset])
  return null
}
