import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useComments } from '@/services/comments/hooks'
import type { Comment } from '@/types/comment'

/** The comments, or why there are none to show. */
export function CommentList({
  emptyHint,
  children,
}: {
  emptyHint: string
  children: (comment: Comment) => ReactNode
}) {
  const comments = useComments()

  if (comments.data?.length) return comments.data.map(children)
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
