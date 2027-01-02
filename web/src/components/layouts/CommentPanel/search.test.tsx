// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { embed } from '@/lib/search/embed'
import { CommentStoreContext } from '@/services/comments/hooks'
import { createLocalStore } from '@/services/comments/localStore'
import { useViewer } from '@/store/viewerSlice'
import type { CommentStore } from '@/types/comment'
import { CommentPanel } from './CommentPanel'

vi.mock('@/lib/search/embed', () => ({ embed: vi.fn() }))
const model = vi.mocked(embed)

const spot = {
  point: [0, 0, 0],
  camera: { position: [1, 1, 1], target: [0, 0, 0] },
} satisfies Parameters<ReturnType<typeof useViewer.getState>['startDraft']>[0]

const ROCK = 'Loose rock in the roof'
const SEEPAGE = 'Seepage on the east wall'
const WATER = 'Water on the floor'
/** By the text the model is given. */
const CLOSENESS: Record<string, number> = { [ROCK]: 0, [WATER]: 1, [`${SEEPAGE} (water leak)`]: 2 }
/** Everything that is not a comment is the query. */
const fakeEmbed = async (texts: string[]) => texts.map((text) => [CLOSENESS[text] ?? 9, 1])

const clean = useViewer.getState()
let store: CommentStore
let client: QueryClient

beforeEach(async () => {
  localStorage.clear()
  useViewer.setState(clean, true)
  store = createLocalStore()
  for (const text of [ROCK, SEEPAGE, WATER]) await store.add({ ...spot, text })
  model.mockReset().mockRejectedValue(new Error('offline'))
})
afterEach(cleanup)

async function open() {
  client = new QueryClient()
  render(
    <QueryClientProvider client={client}>
      <CommentStoreContext value={store}>
        <CommentPanel />
      </CommentStoreContext>
    </QueryClientProvider>,
  )
  await screen.findByText(ROCK)
  return userEvent.setup()
}

const box = () => screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search comments' })
/** The numbers of the comments that show, from the top. */
const shown = () =>
  screen.queryAllByRole('article').map((row) => Number(row.ariaLabel?.match(/\d+/)?.[0]))
const row = (number: number) => screen.getByRole('article', { name: `Comment ${number} by You` })

it('does not load the model before a search', async () => {
  await open()
  expect(shown()).toEqual([1, 2, 3])
  expect(model).not.toHaveBeenCalled()
})

it('matches words at once, then puts the closest in meaning first', async () => {
  let ready = () => {}
  const loaded = new Promise<void>((done) => (ready = done))
  model.mockImplementation((texts) => loaded.then(() => fakeEmbed(texts)))
  const user = await open()
  await user.type(box(), 'water')
  expect(shown()).toEqual([3])
  screen.getByText('Matching words. Getting ready to search by meaning…')
  await waitFor(() => expect(model).toHaveBeenCalled())
  await act(async () => ready())
  await screen.findByText('Closest in meaning first.')
  expect(shown()).toEqual([2, 3, 1])
  await user.clear(box())
  expect(shown()).toEqual([1, 2, 3])
})

/** The model answers only when told to, in any order. */
function holdModel() {
  const answers = new Map<string, () => void>()
  model.mockImplementation(
    (texts) => new Promise((done) => answers.set(texts[0], () => done(fakeEmbed(texts)))),
  )
  return async (query: string) => {
    await waitFor(() => expect(answers.has(query)).toBe(true))
    await act(async () => answers.get(query)!())
  }
}

it('does not call the order of the last query the order of the new one', async () => {
  const answer = holdModel()
  const user = await open()
  await user.type(box(), 'water')
  await answer('water')
  screen.getByText('Closest in meaning first.')
  await user.type(box(), 's')
  expect(screen.queryByText('Closest in meaning first.')).toBeNull()
  screen.getByText('Searching by meaning…')
  expect(shown()).toEqual([2, 3, 1]) // no jump to other results and back
  await answer('waters')
  screen.getByText('Closest in meaning first.')
})

it('drops a late answer for an old query', async () => {
  const answer = holdModel()
  const user = await open()
  await user.type(box(), 'water')
  await waitFor(() => expect(model).toHaveBeenCalledTimes(1))
  await user.clear(box())
  await user.type(box(), 'roof')
  await waitFor(() => expect(model).toHaveBeenCalledTimes(2))
  CLOSENESS[ROCK] = 3 // the closest to "roof"
  await answer('roof')
  CLOSENESS[ROCK] = 0
  expect(shown()).toEqual([1, 2, 3])
  await answer('water')
  expect(shown()).toEqual([1, 2, 3])
  screen.getByText('Closest in meaning first.')
})

it('stays with words when the model does not load', async () => {
  const user = await open()
  await user.type(box(), 'wall')
  await screen.findByText('Matching words only. Search by meaning isn’t available now.')
  expect(shown()).toEqual([2])
})

it('says when nothing matches, and clears the search', async () => {
  const user = await open()
  await user.type(box(), 'gas')
  expect(shown()).toEqual([])
  screen.getByText('No matches')
  screen.getByText('No comment mentions “gas”.')
  await user.click(screen.getByRole('button', { name: 'Clear search' }))
  expect(shown()).toEqual([1, 2, 3])
  expect(box().value).toBe('')
  expect(document.activeElement).toBe(box())
})

it('keeps a draft and an open reply while the results change', async () => {
  const user = await open()
  act(() => useViewer.getState().startDraft(spot))
  await user.type(screen.getByRole('textbox', { name: 'Comment' }), 'New crack')
  await user.click(within(row(1)).getByRole('button', { name: 'Reply' }))
  await user.type(screen.getByRole('textbox', { name: 'Reply' }), 'Barred down')
  await user.type(box(), 'water')
  expect(shown()).toEqual([3, 1])
  await user.clear(box())
  await user.type(box(), 'gas')
  expect(shown()).toEqual([1])
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Reply' }).value).toBe('Barred down')
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Comment' }).value).toBe('New crack')
  await user.click(within(row(1)).getByRole('button', { name: 'Cancel' }))
  expect(shown()).toEqual([])
})

it('shows a comment that was just posted, and then leaves focus in the search box', async () => {
  const user = await open()
  await user.type(box(), 'water')
  act(() => useViewer.getState().startDraft(spot))
  await user.type(screen.getByRole('textbox', { name: 'Comment' }), 'New crack')
  await user.click(screen.getByRole('button', { name: 'Post comment' }))
  await waitFor(() => expect(shown()).toEqual([1, 2, 3, 4]))
  expect(box().value).toBe('')
  await user.type(box(), 'water')
  await user.clear(box())
  await user.type(box(), 'crack')
  expect(shown()).toEqual([4])
  expect(document.activeElement).toBe(box())
})

it('puts a comment that arrives during a search in the results', async () => {
  const user = await open()
  await user.type(box(), 'water')
  await store.add({ ...spot, text: 'More water' })
  await act(() => client.invalidateQueries())
  await waitFor(() => expect(shown()).toEqual([3, 4]))
})
