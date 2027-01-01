// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CommentStoreContext } from '@/services/comments/hooks'
import { createLocalStore } from '@/services/comments/localStore'
import { useViewer } from '@/store/viewerSlice'
import { CommentSheet } from './CommentSheet'

beforeEach(() => localStorage.clear())
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const ROW = 100
const LIST = 300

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
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CommentStoreContext value={store}>
        <CommentSheet />
      </CommentStoreContext>
    </QueryClientProvider>,
  )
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
