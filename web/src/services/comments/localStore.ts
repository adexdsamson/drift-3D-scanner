import { checkText, CommentError, MAX_COMMENTS } from '@/types/comment'
import type { Comment, CommentStore } from '@/types/comment'

export const STORAGE_KEY = 'drift.comments'

/** Who writes, until there are guest sessions. */
const AUTHOR = { authorId: 'me', authorName: 'You' }

/** `next` is kept apart from the comments, so that deleting the last one does not free its number. */
type Saved = { next: number; comments: Comment[] }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isVec3 = (value: unknown) =>
  Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)

const hasTexts = (value: unknown, keys: string[]): value is Record<string, unknown> =>
  isObject(value) && keys.every((key) => typeof value[key] === 'string')

const isComment = (value: unknown) =>
  hasTexts(value, ['id', 'text', 'authorId', 'authorName', 'createdAt']) &&
  Number.isInteger(value.number) &&
  (value.status === 'open' || value.status === 'resolved') &&
  isVec3(value.point) &&
  isObject(value.camera) &&
  isVec3(value.camera.position) &&
  isVec3(value.camera.target) &&
  Array.isArray(value.replies) &&
  value.replies.every((reply) => hasTexts(reply, ['id', 'text', 'authorName', 'createdAt']))

const isSaved = (value: unknown): value is Saved =>
  isObject(value) &&
  Number.isInteger(value.next) &&
  Array.isArray(value.comments) &&
  value.comments.every(isComment)

function read(): Saved {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '')
    if (isSaved(saved)) {
      const numbers = saved.comments.map((comment) => comment.number)
      return { ...saved, next: Math.max(saved.next, ...numbers.map((number) => number + 1)) }
    }
  } catch {
    // Nothing saved yet, or not JSON.
  }
  return { next: 1, comments: [] }
}

const write = (saved: Saved) => localStorage.setItem(STORAGE_KEY, JSON.stringify(saved))

function find({ comments }: Saved, id: string) {
  const comment = comments.find((c) => c.id === id)
  if (!comment) throw new CommentError('gone')
  return comment
}

const stamp = () => ({ id: crypto.randomUUID(), createdAt: new Date().toISOString() })

/** Comments in this browser. Every call reads storage again, so that two tabs can't undo each other. */
export function createLocalStore(): CommentStore {
  return {
    async list() {
      return read().comments
    },
    async add({ point, camera, text }) {
      const checked = checkText(text)
      const { next, comments } = read()
      if (comments.length >= MAX_COMMENTS) throw new CommentError('full')
      const comment: Comment = {
        ...stamp(),
        ...AUTHOR,
        number: next,
        point,
        camera,
        text: checked,
        status: 'open',
        replies: [],
      }
      write({ next: next + 1, comments: [...comments, comment] })
      return comment
    },
    async update(id, { text, status }) {
      const saved = read()
      const comment = find(saved, id)
      if (text !== undefined) comment.text = checkText(text)
      if (status !== undefined) comment.status = status
      write(saved)
      return comment
    },
    async remove(id) {
      const saved = read()
      const comment = find(saved, id)
      write({ ...saved, comments: saved.comments.filter((c) => c !== comment) })
    },
    async reply(id, text) {
      const saved = read()
      const reply = { ...stamp(), text: checkText(text), authorName: AUTHOR.authorName }
      find(saved, id).replies.push(reply)
      write(saved)
      return reply
    },
  }
}
