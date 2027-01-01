import type { Comment } from '@/types/comment'
import { withPlainWords } from './mineTerms'

/** Turns each text into a list of numbers. Texts with a similar meaning point the same way. */
export type Embed = (texts: string[]) => Promise<number[][]>

const textsOf = ({ text, replies }: Comment) => [text, ...replies.map((reply) => reply.text)]

/** If every word of the query is in the comment or its replies. */
export function mentions(comment: Comment, query: string) {
  const text = textsOf(comment).join('\n').toLowerCase()
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word))
}

const dot = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + value * b[i], 0)

/** 1 when both point the same way. 0 if one of them has no direction. */
const cosine = (a: number[], b: number[]) => dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b)) || 0

/**
 * With `embed`, every comment, the closest in meaning first. A comment is as close as the closest
 * of its text and replies. Without it, only the comments that mention the query.
 * Rejects if `embed` does.
 */
export async function rank(query: string, comments: Comment[], embed?: Embed): Promise<Comment[]> {
  const wanted = query.trim()
  if (!wanted) return comments
  if (!embed) return comments.filter((comment) => mentions(comment, wanted))

  // Only the model gets the plain words. The query stays as typed.
  const texts = comments.flatMap(textsOf).map(withPlainWords)
  const [target, ...vectors] = await embed([wanted, ...texts])
  let next = 0
  return comments
    .map((comment) => {
      const own = vectors.slice(next, (next += 1 + comment.replies.length))
      return { comment, score: Math.max(...own.map((vector) => cosine(target, vector))) }
    })
    .sort((a, b) => b.score - a.score)
    .map(({ comment }) => comment)
}
