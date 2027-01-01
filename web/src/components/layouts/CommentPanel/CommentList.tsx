import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useComments } from '@/services/comments/hooks'
import type { Comment } from '@/types/comment'

const NONE: Comment[] = []

/** The comments, and after they are deleted also those in `keep`, as they last were. */
function useRows(comments: Comment[], keep: string[]) {
  const [seen, setSeen] = useState(comments)
  const [deleted, setDeleted] = useState(NONE)
  if (comments !== seen) {
    const isGone = ({ id }: Comment) => !comments.some((comment) => comment.id === id)
    setSeen(comments)
    setDeleted([...deleted, ...seen].filter((old) => keep.includes(old.id) && isGone(old)))
  }
  const kept = deleted.filter(({ id }) => keep.includes(id))
  const rows = [...comments, ...kept].sort((a, b) => a.number - b.number)
  return { rows, kept }
}

/** The comments, or why there are none to show. */
export function CommentList({
  emptyHint,
  keep = [],
  children,
}: {
  emptyHint: string
  /** Comments to keep a row for if they are deleted. */
  keep?: string[]
  children: (comment: Comment, gone: boolean) => ReactNode
}) {
  const comments = useComments()

  const { rows, kept } = useRows(comments.data ?? NONE, keep)

  if (rows.length) return rows.map((comment) => children(comment, kept.includes(comment)))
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
