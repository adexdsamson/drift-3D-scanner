import type { CameraPose, Vec3 } from './scan'

export type Reply = { id: string; text: string; authorName: string; createdAt: string }

/** `point` and `camera` are in the file's coordinates. Times are ISO 8601. */
export type Comment = {
  id: string
  /** Shown on the pin. Never used again, even after a delete. */
  number: number
  point: Vec3
  camera: CameraPose
  text: string
  status: 'open' | 'resolved'
  authorId: string
  authorName: string
  createdAt: string
  replies: Reply[]
}

export type NewComment = Pick<Comment, 'point' | 'camera' | 'text'>
/** The same for each try to post one thing, so that it is made once. New for the next thing. */
export type RequestId = string
export type CommentPatch = Partial<Pick<Comment, 'text' | 'status'>>

export interface CommentStore {
  list(): Promise<Comment[]>
  add(input: NewComment & { requestId?: RequestId }): Promise<Comment>
  update(id: string, patch: CommentPatch): Promise<Comment>
  remove(id: string): Promise<void>
  reply(id: string, text: string, requestId?: RequestId): Promise<Reply>
}

export const MAX_TEXT = 500
export const MAX_COMMENTS = 100

const MESSAGES = {
  empty: 'Write something before you post.',
  long: 'Shorten this to 500 characters or fewer.',
  full: 'This room is full at 100 comments. Ask the lead to delete one.',
  fullReplies: 'This comment is full at 50 replies.',
  gone: 'This comment was already deleted. The list is up to date.',
  busy: 'Too many requests. Wait a minute, then try again.',
  refused: 'You can’t do this with the role you have now.',
}

/** A refusal by the store. Its message can be shown as it is. */
export class CommentError extends Error {
  readonly reason: keyof typeof MESSAGES

  constructor(reason: keyof typeof MESSAGES) {
    super(MESSAGES[reason])
    this.reason = reason
  }
}

/** The text to keep. Throws when it is empty or too long. */
export function checkText(text: string) {
  const trimmed = text.trim()
  if (!trimmed) throw new CommentError('empty')
  if (trimmed.length > MAX_TEXT) throw new CommentError('long')
  return trimmed
}
