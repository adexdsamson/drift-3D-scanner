// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Toaster } from '@/hooks/useToaster'
import { CommentStoreContext } from '@/services/comments/hooks'
import { createLocalStore } from '@/services/comments/localStore'
import { useViewer } from '@/store/viewerSlice'
import { CommentError, type CommentStore } from '@/types/comment'
import { CommentPanel } from './CommentPanel'

const spot = {
  point: [600000, 5100000, 300],
  camera: { position: [600001, 5100002, 303], target: [600000, 5100000, 300] },
} satisfies Parameters<ReturnType<typeof useViewer.getState>['startDraft']>[0]

const clean = useViewer.getState()
let store: CommentStore
let client: QueryClient

beforeEach(() => {
  localStorage.clear()
  useViewer.setState(clean, true)
  store = createLocalStore()
})
afterEach(cleanup)

function open() {
  client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })
  render(
    <QueryClientProvider client={client}>
      <CommentStoreContext value={store}>
        <CommentPanel />
        <Toaster />
      </CommentStoreContext>
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

const row = (number: number) => screen.findByRole('article', { name: `Comment ${number} by You` })
const button = (name: string, within_?: HTMLElement) =>
  (within_ ? within(within_) : screen).getByRole('button', { name })

it('says what to do when there is nothing yet', async () => {
  open()
  expect(await screen.findByText('No comments yet')).toBeTruthy()
  expect(screen.getByText('Click a spot on the scan to pin the first one.')).toBeTruthy()
})

it('posts the draft, selects it and says so', async () => {
  const user = open()
  act(() => useViewer.getState().startDraft(spot))
  await user.type(screen.getByRole('textbox', { name: 'Comment' }), 'Loose rock')
  await user.click(button('Post comment'))
  const posted = await row(1)
  expect(within(posted).getByText('Loose rock')).toBeTruthy()
  const [comment] = await store.list()
  expect(comment).toMatchObject(spot)
  expect(useViewer.getState()).toMatchObject({ draft: null, selection: { id: comment.id } })
  expect(screen.getByRole('status').textContent).toBe('Comment 1 posted')
  await waitFor(() => expect(document.activeElement).toBe(button('Loose rock')))
})

it('keeps the draft and its text when the post fails', async () => {
  store = { ...store, add: () => Promise.reject(new Error('network')) }
  const user = open()
  act(() => useViewer.getState().startDraft(spot))
  const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Comment' })
  await user.type(box, 'Loose rock')
  await user.click(button('Post comment'))
  expect(await screen.findByText('Couldn’t post. Your text is still here. Try again.')).toBeTruthy()
  expect(box.value).toBe('Loose rock')
  expect(useViewer.getState().draft).toEqual(spot)
})

it('keeps the text when another spot is picked or the panel is put away', async () => {
  const user = open()
  act(() => useViewer.getState().startDraft(spot))
  await user.type(screen.getByRole('textbox', { name: 'Comment' }), 'Loose rock')
  await user.click(button('Hide comments'))
  expect(document.activeElement).toBe(button('Comments (0)'))
  expect(screen.queryByRole('textbox')).toBeNull()
  act(() => useViewer.getState().startDraft({ ...spot, point: [1, 2, 3] }))
  const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Comment' })
  expect(box.value).toBe('Loose rock')
  await waitFor(() => expect(document.activeElement).toBe(box))
})

it('flies to the saved camera when the text is chosen', async () => {
  const { id } = await store.add({ ...spot, text: 'Loose rock' })
  const user = open()
  await row(1)
  await user.click(button('Loose rock'))
  expect(useViewer.getState()).toMatchObject({ focus: spot.camera, selection: { id } })
  expect((await row(1)).dataset.selected).toBe('true')
})

it('edits, replies, resolves and reopens', async () => {
  await store.add({ ...spot, text: 'Loose rock' })
  const user = open()
  const comment = await row(1)

  await user.click(button('Edit', comment))
  const edit = within(comment).getByRole<HTMLTextAreaElement>('textbox', { name: 'Edit comment' })
  expect(edit.value).toBe('Loose rock')
  await user.clear(edit)
  await user.type(edit, 'Loose slab')
  await user.click(button('Save changes', comment))
  await waitFor(() => expect(document.activeElement).toBe(button('Loose slab')))

  await user.click(button('Reply', comment))
  await user.type(within(comment).getByRole('textbox', { name: 'Reply' }), 'Barred down')
  await user.click(button('Post reply', comment))
  expect(await within(comment).findByText('Barred down')).toBeTruthy()

  await user.click(button('Resolve', comment))
  expect(await within(comment).findByText('Resolved')).toBeTruthy()
  expect(screen.getByRole('status').textContent).toBe('Comment 1 resolved')
  await user.click(await within(comment).findByRole('button', { name: 'Reopen' }))
  await within(comment).findByRole('button', { name: 'Resolve' })

  expect(await store.list()).toMatchObject([
    { text: 'Loose slab', status: 'open', replies: [{ text: 'Barred down' }] },
  ])
})

it('asks before it deletes', async () => {
  await store.add({ ...spot, text: 'Loose rock' })
  const user = open()
  await user.click(button('Delete', await row(1)))
  const dialog = screen.getByRole('alertdialog', { name: 'Delete comment 1?' })
  expect(dialog.textContent).toContain('Its replies are deleted too. This can’t be undone.')
  expect(document.activeElement).toBe(button('Keep comment'))
  await user.click(button('Keep comment'))
  expect(await store.list()).toHaveLength(1)
  await waitFor(() => expect(document.activeElement?.textContent).toBe('Delete'))

  await user.click(button('Delete', await row(1)))
  await user.click(button('Delete comment'))
  expect(await screen.findByText('No comments yet')).toBeTruthy()
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(await store.list()).toEqual([])
  expect(screen.getByRole('status').textContent).toBe('Comment 1 deleted')
  await waitFor(() => expect(document.activeElement?.tagName).toBe('H2'))
})

it('says so when a change fails, and when the comment is already gone', async () => {
  const local = store
  await local.add({ ...spot, text: 'Loose rock' })
  store = { ...local, update: () => Promise.reject(new Error('network')) }
  const user = open()
  await user.click(button('Resolve', await row(1)))
  expect(await within(await row(1)).findByText('Couldn’t resolve. Try again.')).toBeTruthy()

  store.update = async (id) => {
    await local.remove(id)
    throw new CommentError('gone')
  }
  await user.click(button('Resolve', await row(1)))
  expect(await screen.findByText('No comments yet')).toBeTruthy()
  expect(screen.getByRole('status').textContent).toBe(
    'This comment was already deleted. The list is up to date.',
  )
})

const GONE = 'This comment was already deleted. The list is up to date.'

it.each(['Reply', 'Edit'])('keeps what was typed when the comment goes: %s', async (action) => {
  const { id } = await store.add({ ...spot, text: 'Loose rock' })
  await store.add({ ...spot, text: 'Seepage' })
  const user = open()
  const comment = await row(1)
  await user.click(button(action, comment))
  const box = within(comment).getByRole<HTMLTextAreaElement>('textbox')
  await user.clear(box)
  await user.type(box, 'Barred down')

  await store.remove(id)
  await act(() => client.invalidateQueries())
  expect(await within(comment).findByText(GONE)).toBeTruthy()
  expect(comment.isConnected).toBe(true)
  expect(box.value).toBe('Barred down')
  expect(box.readOnly).toBe(true)
  const post = within(comment).getByRole<HTMLButtonElement>('button', { name: /^(Post|Save)/ })
  expect(post.disabled).toBe(true)
  expect(screen.getByRole('heading', { name: 'Comments (1)' })).toBeTruthy()

  await user.click(button('Cancel', comment))
  expect(comment.isConnected).toBe(false)
  expect(document.activeElement?.tagName).toBe('H2')
})

it.each(['Reply', 'Edit'])('keeps what was typed when the store says gone: %s', async (action) => {
  const { id } = await store.add({ ...spot, text: 'Loose rock' })
  const user = open()
  const comment = await row(1)
  await user.click(button(action, comment))
  const box = within(comment).getByRole<HTMLTextAreaElement>('textbox')
  await user.clear(box)
  await user.type(box, 'Barred down')
  await store.remove(id)
  await user.click(within(comment).getByRole('button', { name: /^(Post|Save)/ }))
  expect(await within(comment).findByText(GONE)).toBeTruthy()
  await screen.findByRole('heading', { name: 'Comments (0)' })
  expect(comment.isConnected).toBe(true)
  expect(box.value).toBe('Barred down')
  expect(box.readOnly).toBe(true)
  await user.click(button('Cancel', comment))
  expect(await screen.findByText('No comments yet')).toBeTruthy()
})

it('leaves the next draft alone when a slow post ends', async () => {
  const local = store
  let finish = () => {}
  const held = new Promise<void>((done) => (finish = done))
  store = { ...local, add: (input) => held.then(() => local.add(input)) }
  const user = open()
  act(() => useViewer.getState().startDraft(spot))
  await user.type(screen.getByRole('textbox'), 'Slow')
  await user.click(button('Post comment'))
  await user.click(button('Cancel'))
  const next = { ...spot, point: [1, 2, 3] as [number, number, number] }
  act(() => useViewer.getState().startDraft(next))
  const box = screen.getByRole<HTMLTextAreaElement>('textbox')
  await user.type(box, 'Next')

  await act(async () => finish())
  expect(await screen.findByText('Comment 1 posted')).toBeTruthy()
  await row(1)
  expect(useViewer.getState()).toMatchObject({ draft: next, selection: null })
  expect(box.isConnected).toBe(true)
  expect(box.value).toBe('Next')
  expect(document.activeElement).toBe(box)
})

it('leaves the next reply alone when a slow reply ends', async () => {
  const local = store
  await local.add({ ...spot, text: 'Loose rock' })
  let finish = () => {}
  const held = new Promise<void>((done) => (finish = done))
  store = { ...local, reply: (id, text) => held.then(() => local.reply(id, text)) }
  const user = open()
  const comment = await row(1)
  await user.click(button('Reply', comment))
  await user.type(within(comment).getByRole('textbox'), 'Slow')
  await user.click(button('Post reply', comment))
  await user.click(button('Cancel', comment))
  await user.click(button('Reply', comment))
  await user.type(within(comment).getByRole('textbox'), 'Next')
  await act(async () => finish())
  expect(await within(comment).findByText('Slow')).toBeTruthy()
  expect(within(comment).getByRole<HTMLTextAreaElement>('textbox').value).toBe('Next')
})

it('tries again when the list does not load', async () => {
  const local = store
  let down = true
  store = { ...local, list: () => (down ? Promise.reject(new CommentError('gone')) : local.list()) }
  const user = open()
  const again = await screen.findByRole('button', { name: 'Try again' })
  down = false
  await user.click(again)
  expect(await screen.findByText('No comments yet')).toBeTruthy()
})

/** Makes one call of the store wait. The test says how it ends. */
function hold(method: 'add' | 'reply' | 'update' | 'remove') {
  let end!: { ok: () => void; fail: () => void }
  const local = store
  const held = new Promise<void>((done, refuse) => {
    end = { ok: done, fail: () => refuse(new Error('network')) }
  })
  const call = local[method] as (...input: unknown[]) => Promise<unknown>
  store = { ...local, [method]: (...input: unknown[]) => held.then(() => call(...input)) }
  return end
}

it('waits for a delete that is running, and keeps the focus', async () => {
  await store.add({ ...spot, text: 'Loose rock' })
  const end = hold('remove')
  const user = open()
  await user.click(button('Delete', await row(1)))
  await user.click(button('Delete comment'))
  const deleting = button('Deleting…')
  expect(document.activeElement).toBe(deleting)
  await user.click(button('Keep comment'))
  await user.keyboard('{Escape}')
  expect(screen.getByRole('alertdialog')).toBeTruthy()

  await act(async () => end.fail())
  expect(await screen.findByText('Couldn’t delete. Try again.')).toBeTruthy()
  expect(screen.getByRole('alertdialog').contains(document.activeElement)).toBe(true)
  await user.click(button('Keep comment'))
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

it('deletes once when Delete is pressed twice', async () => {
  await store.add({ ...spot, text: 'Loose rock' })
  const end = hold('remove')
  const remove = vi.spyOn(store, 'remove')
  const user = open()
  await user.click(button('Delete', await row(1)))
  await user.click(button('Delete comment'))
  await user.click(button('Deleting…'))
  await act(async () => end.ok())
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  expect(remove).toHaveBeenCalledTimes(1)
})

it.each([
  ['Reply', 'reply', 'Post reply', 'Couldn’t post the reply that you cancelled.'],
  ['Edit', 'update', 'Save changes', 'Couldn’t save the changes that you cancelled.'],
  ['', 'add', 'Post comment', 'Couldn’t post the comment that you cancelled.'],
] as const)('says so when a cancelled post fails: %s', async (action, method, submit, words) => {
  await store.add({ ...spot, text: 'Loose rock' })
  const end = hold(method)
  const user = open()
  const comment = await row(1)
  if (action) await user.click(button(action, comment))
  else act(() => useViewer.getState().startDraft(spot))
  await user.type(screen.getByRole('textbox'), 'Barred down')
  await user.click(button(submit))
  await user.click(button('Cancel'))
  await act(async () => end.fail())
  expect(await screen.findByText(words)).toBeTruthy()
})

it('has one row for a comment that goes, comes back and goes again', async () => {
  const comment = await store.add({ ...spot, text: 'Loose rock' })
  let listed = [comment]
  store = { ...store, list: async () => listed }
  const user = open()
  await user.click(button('Reply', await row(1)))
  for (const next of [[], [comment], []]) {
    listed = next
    await act(() => client.invalidateQueries())
    await screen.findByRole('heading', { name: `Comments (${next.length})` })
  }
  expect(screen.getAllByRole('article')).toHaveLength(1)
})
