// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CommentStoreContext } from '@/services/comments/hooks'
import { createLocalStore } from '@/services/comments/localStore'
import { useViewer } from '@/store/viewerSlice'
import { CommentSheet } from './CommentSheet'

const clean = useViewer.getState()

beforeEach(() => {
  localStorage.clear()
  useViewer.setState(clean, true)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const ROW = 100
const LIST = 300

function show(store = createLocalStore()) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <CommentStoreContext value={store}>
        <CommentSheet />
      </CommentStoreContext>
    </QueryClientProvider>,
  )
}

const top = () => screen.getByRole('button', { name: /^Comments/ })
const isOpen = () => top().getAttribute('aria-expanded') === 'true'

/** jsdom has no layout: rows of 100px in a list of 300px that starts 900px down the page. */
function layOut() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const list = this.closest('[data-scroll]')
    if (!list) return new DOMRect()
    if (this === list) return new DOMRect(0, 900, 390, LIST)
    const index = [...list.querySelectorAll('article')].indexOf(this as HTMLElement)
    return new DOMRect(0, 900 + index * ROW - list.scrollTop, 390, ROW)
  })
}

it('scrolls only its list to the chosen comment, open or closed', async () => {
  const everything = vi.fn()
  Element.prototype.scrollIntoView = everything
  layOut()
  const store = createLocalStore()
  for (let i = 1; i <= 12; i++) {
    await store.add({
      point: [0, 0, 0],
      camera: { position: [1, 1, 1], target: [0, 0, 0] },
      text: `Spot ${i}`,
    })
  }
  const comments = await store.list()
  show(store)
  const row = await screen.findByRole('article', { name: 'Comment 12 by You', hidden: true })
  const list = row.closest('[data-scroll]')!

  act(() => useViewer.getState().showComment(comments[11]))
  expect(everything).not.toHaveBeenCalled()
  expect(list.scrollTop).toBe(12 * ROW - LIST)
  act(() => useViewer.getState().showComment(comments[10])) // already in view
  expect(list.scrollTop).toBe(12 * ROW - LIST)
  act(() => useViewer.getState().showComment(comments[1]))
  expect(list.scrollTop).toBe(ROW)
})

it('opens and closes with a tap, and its list takes no focus while it is closed', () => {
  show()
  const list = document.querySelector('[data-scroll]')!
  expect(isOpen()).toBe(false)
  expect(list.hasAttribute('inert')).toBe(true)
  fireEvent.click(top())
  expect(isOpen()).toBe(true)
  expect(list.hasAttribute('inert')).toBe(false)
  fireEvent.click(top())
  expect(isOpen()).toBe(false)
})

it('follows a drag of its top, and the click after that does not undo it', () => {
  vi.stubGlobal('DOMMatrix', class { m42 = 400 }) // closed
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(468)
  Element.prototype.setPointerCapture = () => {}
  show()
  const at = (clientY: number) => ({ pointerId: 1, isPrimary: true, clientY })
  const sheet = screen.getByRole('region', { name: 'Comments' })
  fireEvent.pointerDown(top(), at(800))
  fireEvent.pointerMove(top(), at(500))
  expect(sheet.style.transform).toBe('translateY(100px)')
  fireEvent.pointerUp(top(), at(500))
  fireEvent.click(top())
  expect(isOpen()).toBe(true)
  expect(sheet.style.transform).toBe('')
  vi.unstubAllGlobals()
})

it('closes to show the spot of a comment, looking straight at it', async () => {
  const store = createLocalStore()
  await store.add({
    point: [5, 6, 7],
    camera: { position: [1, 1, 1], target: [0, 0, 0] },
    text: 'Loose rock',
  })
  show(store)
  fireEvent.click(top())
  fireEvent.click(await screen.findByRole('button', { name: 'Loose rock' }))
  expect(isOpen()).toBe(false)
  expect(useViewer.getState().focus).toEqual({ position: [1, 1, 1], target: [5, 6, 7] })
})

it('is for reading only', async () => {
  const store = createLocalStore()
  await store.add({
    point: [0, 0, 0],
    camera: { position: [1, 1, 1], target: [0, 0, 0] },
    text: 'Loose rock',
  })
  show(store)
  fireEvent.click(top())
  await screen.findByText('Loose rock')
  const names = screen.getAllByRole('button').map((button) => button.textContent)
  expect(names).toEqual(['Comments (1)Viewing only on phones', 'Loose rock'])
  expect(screen.queryByRole('textbox')).toBeNull()
})

it('is closed when it comes back after a wide window', () => {
  const { unmount } = show()
  fireEvent.click(top())
  unmount()
  show()
  expect(isOpen()).toBe(false)
})
