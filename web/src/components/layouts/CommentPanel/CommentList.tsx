import { useState } from 'react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useComments } from '@/services/comments/hooks'
import { usePolling } from '@/services/polling'
import type { Comment } from '@/types/comment'
import type { Search } from './useSearch'

const NONE: Comment[] = []
const NO_IDS: string[] = []

/** Why a comment is not in the list any more: it was deleted, or this is another room's list. */
export type Gone = 'deleted' | 'moved'

/** The comments, and after they go also those in `keep`, as they last were. */
function useRows(comments: Comment[], room: string, keep: string[]) {
  const [seen, setSeen] = useState({ comments, room })
  const [gone, setGone] = useState<{ comment: Comment; why: Gone }[]>([])
  const isListed = ({ id }: Comment) => comments.some((comment) => comment.id === id)
  // Also drops one that came back: it would have two rows if it goes again.
  const isKept = ({ comment }: { comment: Comment }) =>
    keep.includes(comment.id) && !isListed(comment)
  if (comments !== seen.comments || room !== seen.room) {
    const why: Gone = room === seen.room ? 'deleted' : 'moved'
    const lost = seen.comments.filter((old) => keep.includes(old.id) && !isListed(old))
    setSeen({ comments, room })
    setGone([...gone.filter(isKept), ...lost.map((comment) => ({ comment, why }))])
  }
  const kept = gone.filter(isKept)
  const here = comments.map((comment) => ({ comment, why: undefined }))
  return [...here, ...kept].sort((a, b) => a.comment.number - b.comment.number)
}

/** The comments, or why there are none to show. */
export function CommentList({
  emptyHint,
  keep = NO_IDS,
  search = null,
  onClearSearch,
  children,
}: {
  emptyHint: string
  /** Comments to keep a row for if they go. */
  keep?: string[]
  search?: Search
  onClearSearch?: () => void
  /** Gets every comment. The ones that the search leaves out are hidden, so they keep their state. */
  children: (comment: Comment, gone: Gone | undefined, hidden: boolean) => ReactNode
}) {
  const comments = useComments()

  const { room } = usePolling()
  const rows = useRows(comments.data ?? NONE, room, keep)

  const places = search && new Map(search.found.map(({ id }, place) => [id, place]))
  const placeOf = ({ id }: Comment) => places?.get(id) ?? rows.length
  const ordered = places ? [...rows].sort((a, b) => placeOf(a.comment) - placeOf(b.comment)) : rows

  return (
    <>
      {rows.length > 0 && search?.found.length === 0 && (
        <Message title="No matches" body={`No comment mentions “${search.text}”.`}>
          <Button size="sm" variant="secondary" onClick={onClearSearch}>
            Clear search
          </Button>
        </Message>
      )}
      {ordered.map(({ comment, why }) => {
        const isOut = places !== null && !places.has(comment.id)
        // A row with an open form always shows, or people could lose sight of what they typed.
        return children(comment, why, isOut && !keep.includes(comment.id))
      })}
      {rows.length === 0 && comments.data && <Message title="No comments yet" body={emptyHint} />}
      {rows.length === 0 && comments.isError && !comments.data && (
        <div className={MESSAGE}>
          <p role="alert" className="text-sm">
            Couldn’t load the comments.
          </p>
          <Button size="sm" onClick={() => comments.refetch()}>
            Try again
          </Button>
        </div>
      )}
    </>
  )
}

const MESSAGE = 'grid justify-items-center gap-2 px-4 py-8 text-center'

function Message({
  title,
  body,
  children,
}: {
  title: string
  body: string
  children?: ReactNode
}) {
  return (
    <div className={MESSAGE}>
      <h3 className="text-xl leading-[26px] font-semibold tracking-[-0.015em]">{title}</h3>
      <p className="max-w-[32ch] text-sm wrap-anywhere text-muted-foreground">{body}</p>
      {children}
    </div>
  )
}
