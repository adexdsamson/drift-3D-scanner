// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react'
import { createRef, useImperativeHandle, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { CameraPose, Scan, Vec3 } from '@/types/scan'
import type { Rig } from './CameraRig'
import { ScanView, type ScanViewHandle } from './ScanView'

const home: CameraPose = { position: [10, 0, 0], target: [0, 0, 0] }
const hit: Vec3 = [1, 2, 3]
const rig = {
  pose: vi.fn(() => home),
  pick: vi.fn((): Vec3 | null => hit),
  centre: vi.fn((): [number, number] => [400, 300]),
  flyTo: vi.fn(),
  flyHome: vi.fn(),
  cutTo: vi.fn(),
  goHome: vi.fn(),
  flick: vi.fn(),
  stop: vi.fn(),
  orbit: vi.fn(),
  zoom: vi.fn(),
} satisfies Rig

// jsdom has no WebGL. The camera is a stand-in that says what it was asked.
vi.mock('@react-three/fiber', () => ({
  Canvas: ({ children }: { children: ReactNode }) => (
    <>
      <canvas data-testid="canvas" />
      {children}
    </>
  ),
  useFrame: () => {},
  invalidate: () => {},
}))
vi.mock('./ScanPoints', () => ({ ScanPoints: () => null }))
vi.mock('./CameraRig', () => ({
  CameraRig: function CameraRig({ ref }: { ref: Ref<Rig> }) {
    useImperativeHandle(ref, () => rig)
    return null
  },
}))

const scan: Scan = { positions: new Float32Array(3), count: 1, offset: [600000, 5100000, 300] }
const onPick = vi.fn()
const onPin = vi.fn()
const capture = vi.fn()

beforeEach(() => {
  // jsdom can't capture a pointer.
  Element.prototype.setPointerCapture = capture
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

function show(props: Partial<Parameters<typeof ScanView>[0]> = {}) {
  const view = (more: typeof props = {}) => (
    <ScanView scan={scan} pointSize={2} onPick={onPick} {...props} {...more}>
      <button onClick={onPin}>Pin</button>
      {createPortal(<button>Popup</button>, document.body)}
    </ScanView>
  )
  const { rerender } = render(view())
  return { change: (more: typeof props) => rerender(view(more)) }
}

const canvas = () => screen.getByTestId('canvas')
const pin = () => screen.getByRole('button', { name: 'Pin' })
const surface = () => screen.getByRole('application')

/** A pointer event at a time in milliseconds. */
function point(
  type: 'pointerDown' | 'pointerMove' | 'pointerUp' | 'pointerCancel',
  target: Element,
  [x, y]: [number, number],
  time = 0,
  more: PointerEventInit = {},
) {
  const event = createEvent[type](target, {
    pointerId: 1,
    isPrimary: true,
    button: 0,
    clientX: x,
    clientY: y,
    ...more,
  })
  Object.defineProperty(event, 'timeStamp', { value: 1000 + time }) // React reads 0 as none
  fireEvent(target, event)
}

it('picks where a click began, in the view it began in, in file coordinates', () => {
  show()
  point('pointerDown', canvas(), [100, 50])
  point('pointerMove', canvas(), [103, 52], 20)
  point('pointerUp', canvas(), [103, 52], 30)
  expect(rig.cutTo).toHaveBeenCalledExactlyOnceWith(home)
  expect(rig.pick).toHaveBeenCalledExactlyOnceWith(100, 50, [4, 14])
  expect(onPick).toHaveBeenCalledExactlyOnceWith([600001, 5100002, 303], {
    position: [600010, 5100000, 300],
    target: [600000, 5100000, 300],
  })
})

it('keeps turning after a flick, and picks nothing', () => {
  show()
  point('pointerDown', canvas(), [100, 50])
  point('pointerMove', canvas(), [120, 50], 20)
  point('pointerUp', canvas(), [120, 50], 25)
  expect(rig.flick).toHaveBeenCalledExactlyOnceWith([1000, 0])
  expect(rig.pick).not.toHaveBeenCalled()
  expect(rig.cutTo).not.toHaveBeenCalled()
})

it.each([
  ['the scan', canvas],
  ['a pin', pin],
])('asks for the release of a press on %s, wherever it happens', (_, target) => {
  show()
  point('pointerDown', target(), [100, 50])
  expect(capture).toHaveBeenCalledExactlyOnceWith(1)
  expect(capture.mock.contexts[0]).toBe(target()) // or a pin would get no click
})

it('forgets a press that is cancelled', () => {
  show()
  point('pointerDown', canvas(), [100, 50])
  point('pointerCancel', canvas(), [100, 50], 10)
  point('pointerUp', canvas(), [100, 50], 20)
  expect(rig.cutTo).not.toHaveBeenCalled()
  expect(onPick).not.toHaveBeenCalled()
})

const scanView = createRef<ScanViewHandle>()
it.each<[string, (change: ReturnType<typeof show>['change']) => void]>([
  ['a key moves the camera', () => fireEvent.keyDown(surface(), { key: 'ArrowLeft' })],
  ['a comment is shown', (change) => change({ focus: { ...home } })],
  ['another scan opens', (change) => change({ scan: { ...scan } })],
  ['the view is reset', () => scanView.current!.resetView()],
])('does not go back when %s while the button is held', (_, move) => {
  const { change } = show({ ref: scanView })
  point('pointerDown', canvas(), [100, 50])
  move(change)
  point('pointerUp', canvas(), [100, 50], 500)
  expect(rig.cutTo).not.toHaveBeenCalled()
  expect(onPick).not.toHaveBeenCalled()
})

it('puts the view back after a shaky press on a pin, and the pin gets its click', () => {
  show()
  point('pointerDown', pin(), [100, 50])
  point('pointerMove', pin(), [104, 50], 20)
  point('pointerUp', pin(), [104, 50], 30)
  fireEvent.click(pin(), { detail: 1 })
  expect(rig.cutTo).toHaveBeenCalledExactlyOnceWith(home)
  expect(onPin).toHaveBeenCalledOnce()
  expect(onPick).not.toHaveBeenCalled()
})

it('does not click a pin after a drag or a pinch that began on it, but the keyboard can', () => {
  show()
  point('pointerDown', pin(), [100, 50])
  point('pointerMove', pin(), [140, 50], 20)
  point('pointerUp', pin(), [140, 50], 200)
  fireEvent.click(pin(), { detail: 1 })
  point('pointerDown', pin(), [100, 50], 300)
  point('pointerDown', pin(), [150, 50], 310, { pointerId: 2, isPrimary: false })
  fireEvent.click(pin(), { detail: 1 })
  expect(onPin).not.toHaveBeenCalled()
  fireEvent.click(pin(), { detail: 0 })
  expect(onPin).toHaveBeenCalledOnce()
})

it('lets the wheel end a press', () => {
  show()
  point('pointerDown', canvas(), [100, 50])
  fireEvent.wheel(canvas())
  point('pointerUp', canvas(), [100, 50], 30)
  expect(rig.stop).toHaveBeenCalledTimes(2)
  expect(rig.cutTo).not.toHaveBeenCalled()
})

it('leaves a popup of a pin alone', () => {
  show()
  const popup = screen.getByRole('button', { name: 'Popup' })
  point('pointerDown', popup, [100, 50])
  fireEvent.wheel(popup)
  fireEvent.keyDown(popup, { key: 'ArrowLeft' })
  point('pointerUp', popup, [100, 50], 30)
  expect(rig.stop).not.toHaveBeenCalled()
  expect(rig.orbit).not.toHaveBeenCalled()
  expect(capture).not.toHaveBeenCalled()
})

it('moves with the keyboard and pins at the centre', () => {
  show()
  const press = (key: string, more = {}) => fireEvent.keyDown(surface(), { key, ...more })
  press('ArrowLeft')
  expect(rig.orbit).toHaveBeenCalledExactlyOnceWith(-0.12, 0)
  press('+')
  expect(rig.zoom).toHaveBeenCalledExactlyOnceWith(0.88)
  press('0')
  expect(rig.goHome).toHaveBeenCalledOnce()
  press('ArrowLeft', { ctrlKey: true })
  fireEvent.keyDown(pin(), { key: 'ArrowLeft' })
  expect(rig.orbit).toHaveBeenCalledOnce()
  press('Enter')
  press('Enter', { repeat: true })
  expect(rig.pick).toHaveBeenCalledExactlyOnceWith(400, 300, [4, 14, 80])
  expect(onPick).toHaveBeenCalledOnce()
})

it('flies to a new focus, in scene coordinates', () => {
  const { change } = show()
  change({ focus: { position: [600005, 5100000, 300], target: [600000, 5100000, 301] } })
  expect(rig.flyTo).toHaveBeenCalledExactlyOnceWith({ position: [5, 0, 0], target: [0, 0, 1] })
})

it('can only be looked at without onPick', () => {
  show({ onPick: undefined })
  expect(surface().getAttribute('aria-label')).not.toContain('pins a comment')
  point('pointerDown', canvas(), [100, 50])
  point('pointerUp', canvas(), [100, 50], 30)
  fireEvent.keyDown(surface(), { key: 'Enter' })
  expect(rig.pick).not.toHaveBeenCalled()
  fireEvent.keyDown(surface(), { key: 'ArrowUp' })
  expect(rig.orbit).toHaveBeenCalledOnce()
})
