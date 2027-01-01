import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useComments } from '@/services/comments/hooks'
import { usePolling } from '@/services/polling'
import type { Comment } from '@/types/comment'

const NONE: Comment[] = []

/** Why a comment is not in the list any more: it was deleted, or this is another room's list. */
export type Gone = 'deleted' | 'moved'

/** The comments, and after they go also those in `keep`, as they last were. */
function useRows(comments: Comment[], room: string, keep: string[]) {
  const [seen, setSeen] = useState({ comments, room })
  const [gone, setGone] = useState<{ comment: Comment; why: Gone }[]>([])
  const isListed = ({ id }: Comment) => comments.some((comment) => comment.id === id)
  if (comments !== seen.comments || room !== seen.room) {
    const why: Gone = room === seen.room ? 'deleted' : 'moved'
    const lost = seen.comments.filter((old) => keep.includes(old.id) && !isListed(old))
    setSeen({ comments, room })
    setGone([...gone, ...lost.map((comment) => ({ comment, why }))])
  }
  const kept = gone.filter(({ comment }) => keep.includes(comment.id) && !isListed(comment))
  const here = comments.map((comment) => ({ comment, why: undefined }))
  return [...here, ...kept].sort((a, b) => a.comment.number - b.comment.number)
}

/** The comments, or why there are none to show. */
export function CommentList({
  emptyHint,
  keep = [],
  children,
}: {
  emptyHint: string
  /** Comments to keep a row for if they go. */
  keep?: string[]
  children: (comment: Comment, gone: Gone | undefined) => ReactNode
}) {
  const comments = useComments()

  const { room } = usePolling()
  const rows = useRows(comments.data ?? NONE, room, keep)

  if (rows.length) return rows.map(({ comment, why }) => children(comment, why))
  if (comments.isPending) return null
  return (
    <div className="grid justify-items-center gap-2 px-4 py-8 text-center">
      {comments.data ? (
        <>
          <h3 className="text-xl leading-[26px] font-semibold tracking-[-0.015em]">
            No comments yet
          </h3>
          <p className="max-w-[32ch] text-sm text-muted-foreground">{emptyHint}</p>
        </>
      ) : (
        <>
          <p role="alert" className="text-sm">
            Couldn’t load the comments.
          </p>
          <Button size="sm" onClick={() => comments.refetch()}>
            Try again
          </Button>
        </>
      )}
    </div>
  )
}
