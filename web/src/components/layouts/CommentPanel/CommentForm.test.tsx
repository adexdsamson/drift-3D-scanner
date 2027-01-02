// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { CommentError } from '@/types/comment'
import { CommentForm } from './CommentForm'

afterEach(cleanup)

function setup(onSubmit: (text: string, requestId: string) => Promise<unknown> = async () => {}, initialText = '') {
  const submit = vi.fn(onSubmit)
  const cancel = vi.fn()
  render(
    <CommentForm
      label="Comment"
      submitLabel="Post comment"
      initialText={initialText}
      onSubmit={submit}
      onCancel={cancel}
    />,
  )
  const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Comment' })
  const post = screen.getByRole('button', { name: 'Post comment' })
  return { submit, cancel, box, post, user: userEvent.setup() }
}

it('starts in the box', () => {
  const { box } = setup()
  expect(document.activeElement).toBe(box) // At once, or the first keys someone types are lost.
})

it('posts the trimmed text, then clears the box', async () => {
  const { user, box, post, submit } = setup()
  await user.type(box, ' Loose rock ')
  await user.click(post)
  expect(submit).toHaveBeenCalledExactlyOnceWith('Loose rock', expect.any(String))
  expect(box.value).toBe('')
})

it('keeps the text when the post fails, and posts it on the next try', async () => {
  const { user, box, post, submit } = setup()
  submit.mockRejectedValueOnce(new Error('network'))
  await user.type(box, 'Loose rock')
  await user.click(post)
  expect(screen.getByRole('alert').textContent).toBe(
    'Couldn’t post. Your text is still here. Try again.',
  )
  expect(box.value).toBe('Loose rock')
  await user.click(post)
  expect(submit).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('alert').textContent).toBe('')
})

it('shows the store’s own reason', async () => {
  const { user, box, post } = setup(async () => {
    throw new CommentError('full')
  })
  await user.type(box, 'Loose rock')
  await user.click(post)
  expect(screen.getByRole('alert').textContent).toBe(
    'This room is full at 100 comments. Ask the lead to delete one.',
  )
  expect(box.value).toBe('Loose rock')
})

it.each([
  ['', 'Write something before you post.'],
  ['   ', 'Write something before you post.'],
  ['a'.repeat(501), 'Shorten this to 500 characters or fewer.'],
])('explains text it can’t post (%#)', async (text, message) => {
  const { user, box, post, submit } = setup(undefined, text)
  await user.click(post)
  const alert = screen.getByRole('alert')
  expect(alert.textContent).toBe(message)
  expect(box.getAttribute('aria-describedby')).toBe(alert.id)
  expect(box.getAttribute('aria-invalid')).toBe('true')
  expect(box.value).toBe(text)
  expect(submit).not.toHaveBeenCalled()
})

it('allows 500 characters with space around them', async () => {
  const text = 'a'.repeat(500)
  const { user, post, submit } = setup(undefined, ` ${text}\n`)
  expect(screen.getByText('500 / 500')).toBeTruthy()
  await user.click(post)
  expect(submit).toHaveBeenCalledExactlyOnceWith(text, expect.any(String))
})

it('counts characters', async () => {
  const { user, box } = setup()
  await user.type(box, 'Rock')
  expect(screen.getByText('4 / 500')).toBeTruthy()
})

it('posts with Control and Enter, once, and cancels with Escape', async () => {
  let finish = () => {}
  const { user, box, submit, cancel } = setup(() => new Promise<void>((done) => (finish = done)))
  await user.type(box, 'Rock{Control>}{Enter}{Enter}{/Control}')
  expect(submit).toHaveBeenCalledOnce()
  finish()
  await user.type(box, '{Escape}')
  expect(cancel).toHaveBeenCalledOnce()
})

it('sends the same request id again until the text or the spot changes, or it is posted', async () => {
  const submit = vi.fn<(text: string, requestId: string) => Promise<unknown>>()
  submit.mockRejectedValue(new Error('network'))
  const form = (spot: object) => (
    <CommentForm
      label="Comment"
      submitLabel="Post comment"
      focusKey={spot}
      onSubmit={submit}
      onCancel={() => {}}
    />
  )
  const user = userEvent.setup()
  const first = {}
  const { rerender } = render(form(first))
  const box = screen.getByRole('textbox')
  const post = () => user.click(screen.getByRole('button', { name: 'Post comment' }))
  await user.type(box, 'Loose rock')
  await post()
  await user.type(box, ' ') // not kept, so the text is the same
  await post()
  await user.type(box, 's')
  await post()
  const next = {}
  rerender(form(next))
  await post()
  submit.mockResolvedValueOnce(null)
  await post()
  await user.type(box, 'Loose rock s')
  await post()

  const ids = submit.mock.calls.map(([, id]) => id)
  expect(ids[1]).toBe(ids[0])
  expect(ids[4]).toBe(ids[3])
  expect(new Set(ids).size).toBe(4)
})
