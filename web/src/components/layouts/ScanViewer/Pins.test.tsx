// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PerspectiveCamera } from 'three'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Comment } from '@/types/comment'
import type { Vec3 } from '@/types/scan'
import { MarksContext, type Marks } from './marks'
import { Pins } from './Pins'
import { PlaceMarks } from './ScanMark'

const frame = vi.hoisted(() => ({ run: null as ((state: object) => void) | null }))
vi.mock('@react-three/fiber', () => ({
  useFrame: (run: typeof frame.run) => void (frame.run = run),
  invalidate: () => {},
}))

const SIZE = { width: 800, height: 600 }
const offset: Vec3 = [600000, 5100000, 300]
// At the centre, 10 m away, 1 m covers 30px. So x of 1 is 30px right of 400.
const camera = new PerspectiveCamera(90, SIZE.width / SIZE.height, 0.1, 100)
camera.position.set(0, 0, 10)

const comment = (number: number, x: number, more: Partial<Comment> = {}): Comment => ({
  id: `c${number}`,
  number,
  point: [offset[0] + x, offset[1], offset[2]],
  camera: { position: [0, 0, 0], target: [0, 0, 0] },
  text: `Spot ${number}`,
  status: 'open',
  authorId: 'me',
  authorName: 'You',
  createdAt: '2026-01-01T00:00:00Z',
  replies: [],
  ...more,
})

const onSelect = vi.fn()

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  // jsdom has no layout: a button is 44px around the place of its mark.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const mark = this.closest<HTMLElement>('.absolute')
    const [x, y] = mark?.style.transform.match(/[\d.]+(?=px)/g)?.map(Number) ?? [0, 0]
    return new DOMRect(x - 22, y - 22, 44, 44)
  })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function show(comments: Comment[], insetRight = 0, insetBottom = 0) {
  const marks: Marks = new Map()
  render(
    <MarksContext value={marks}>
      <Pins comments={comments} onSelect={onSelect} />
      <PlaceMarks {...{ marks, offset, insetRight, insetBottom }} />
    </MarksContext>,
  )
  frame.run!({ camera, size: SIZE })
}

// Not by role: a hidden button has no name.
const pin = (number: number) =>
  document.querySelector<HTMLElement>(`button[aria-label^="Comment ${number},"]`)!
const click = (number: number, clientX: number) =>
  fireEvent.click(pin(number), { clientX, clientY: 300, detail: 1 })
const visible = (number: number) => getComputedStyle(pin(number)).visibility === 'visible'

it('selects the pin that is clicked', () => {
  show([comment(1, 0), comment(2, 5, { status: 'resolved' })])
  expect(pin(2).getAttribute('aria-label')).toBe('Comment 2, resolved: Spot 2')
  click(2, 550)
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'c2' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('asks which one when pins are on top of each other', async () => {
  show([comment(1, 0), comment(2, 0.1), comment(3, 5)])
  click(2, 401)
  const choices = within(screen.getByRole('dialog', { name: 'Comments at this spot' }))
  expect(choices.getAllByRole('button').map((button) => button.textContent)).toEqual([
    '1Spot 1',
    '2Spot 2',
  ])
  expect(onSelect).not.toHaveBeenCalled()
  await userEvent.click(choices.getByRole('button', { name: 'Comment 1, open: Spot 1' }))
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'c1' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('gives the focus back when nothing is chosen', async () => {
  show([comment(1, 0), comment(2, 0.1)])
  click(2, 401)
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  await vi.waitFor(() => expect(document.activeElement).toBe(pin(2)))
})

it('closes the list on a press or the wheel anywhere else, which the scan does not get', async () => {
  show([comment(1, 0), comment(2, 0.1)])
  const cover = () => document.querySelector('[data-slot="pin-list-cover"]')!
  click(2, 401)
  expect(cover().classList).toContain('touch-none') // or a pinch on it would zoom the page
  await userEvent.click(cover())
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(cover()).toBeNull()

  click(2, 401)
  fireEvent.wheel(screen.getByRole('dialog'))
  expect(screen.getByRole('dialog')).toBeTruthy() // it can scroll
  fireEvent.wheel(cover())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(onSelect).not.toHaveBeenCalled()
})

it('selects the pin that is seen under the pointer, not one whose edge is over it', () => {
  show([comment(1, 0), comment(2, 1)])
  click(2, 400)
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'c1' }))
})

it('lets the keyboard select each pin by itself', () => {
  show([comment(1, 0), comment(2, 0.1)])
  fireEvent.click(pin(1), { detail: 0 })
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'c1' }))
})

it('hides a pin that is out of view or under a panel, so that it can’t take the focus', () => {
  show([comment(1, 0), comment(2, 8), comment(3, 20)])
  expect([1, 2, 3].map(visible)).toEqual([true, true, false])
  cleanup()
  show([comment(1, 0), comment(2, 8)], 200)
  expect([1, 2].map(visible)).toEqual([true, false])
  cleanup()
  show([comment(1, 0)], 0, 310)
  expect(visible(1)).toBe(false)
})
