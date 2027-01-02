import { newId } from '@/lib/id'
import { checkText, CommentError, MAX_COMMENTS } from '@/types/comment'
import type { Comment, CommentStore } from '@/types/comment'

export const STORAGE_KEY = 'drift.comments'
/** A copy of damaged comments, from before the first change after that. The app only says where it is. */
export const BACKUP_KEY = 'drift.comments.backup'

/** The copy that the person has been told about. */
const TOLD_KEY = 'drift.comments.told'

/** Who writes, until there are guest sessions. */
const AUTHOR = { authorId: 'me', authorName: 'You' }

/** `next` is kept apart from the comments, so that deleting the last one does not free its number. */
type Saved = {
  next: number
  comments: Comment[]
  /** The stored text, if some of it is not in `comments`. */
  damaged?: string
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const isVec3 = (value: unknown) =>
  Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)

const hasTexts = (value: unknown, keys: string[]): value is Record<string, unknown> =>
  isObject(value) && keys.every((key) => typeof value[key] === 'string')

const isComment = (value: unknown): value is Comment =>
  hasTexts(value, ['id', 'text', 'authorId', 'authorName', 'createdAt']) &&
  Number.isInteger(value.number) &&
  (value.status === 'open' || value.status === 'resolved') &&
  isVec3(value.point) &&
  isObject(value.camera) &&
  isVec3(value.camera.position) &&
  isVec3(value.camera.target) &&
  Array.isArray(value.replies) &&
  value.replies.every((reply) => hasTexts(reply, ['id', 'text', 'authorName', 'createdAt']))

function parse(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/** Keeps every comment that is whole. */
function read(): Saved {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
  } catch {
    // Storage is switched off.
  }
  if (raw === null) return { next: 1, comments: [] }

  const saved = parse(raw)
  const all: unknown[] = isObject(saved) && Array.isArray(saved.comments) ? saved.comments : []
  const comments = all.filter(isComment)
  const next = isObject(saved) && Number.isInteger(saved.next) ? Number(saved.next) : null
  const isWhole =
    next !== null &&
    isObject(saved) &&
    saved.comments === all &&
    comments.length === all.length
  if (!isWhole && comments.length === 0) return { next: 1, comments, damaged: raw }

  // A damaged comment keeps its number too, as its copy can still be read.
  const numbers = all.map((comment) => (isObject(comment) ? Number(comment.number) : 0))
  return {
    next: Math.max(next ?? 1, ...numbers.filter(Number.isInteger).map((number) => number + 1)),
    comments,
    damaged: isWhole ? undefined : raw,
  }
}

const copyKey = (copy: number) => (copy === 1 ? BACKUP_KEY : `${BACKUP_KEY}.${copy}`)

/** Keeps `raw` beside the comments. Throws if there is no room for it. */
function backUp(raw: string) {
  for (let copy = 1; ; copy++) {
    const key = copyKey(copy)
    const there = localStorage.getItem(key)
    if (there === null) localStorage.setItem(key, raw)
    if (there === null || there === raw) return
  }
}

/** The storage key of the newest damaged comments, if the person has not been told. Copies them first. */
export function findDamage(): string | null {
  try {
    const { damaged } = read()
    if (damaged !== undefined) {
      try {
        backUp(damaged)
      } catch {
        return STORAGE_KEY // No room for a copy. Nothing overwrites them until there is.
      }
    }
    let copies = 0
    while (localStorage.getItem(copyKey(copies + 1)) !== null) copies++
    const newest = copies > 0 ? copyKey(copies) : null
    return newest === localStorage.getItem(TOLD_KEY) ? null : newest
  } catch {
    return null // Storage is switched off.
  }
}

/** Do not say this again. */
export function damageTold(key: string) {
  try {
    localStorage.setItem(TOLD_KEY, key)
  } catch {
    // It is said again at the next visit.
  }
}

function write({ next, comments, damaged }: Saved) {
  if (damaged !== undefined) backUp(damaged)
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ next, comments }))
}

function find({ comments }: Saved, id: string) {
  const comment = comments.find((c) => c.id === id)
  if (!comment) throw new CommentError('gone')
  return comment
}

const stamp = () => ({ id: newId(), createdAt: new Date().toISOString() })

/** Comments in this browser. Every call reads storage again, so that two tabs can't undo each other. */
export function createLocalStore(): CommentStore {
  return {
    async list() {
      return read().comments
    },
    async add({ point, camera, text }) {
      const checked = checkText(text)
      const { next, comments, damaged } = read()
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
      write({ next: next + 1, comments: [...comments, comment], damaged })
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
