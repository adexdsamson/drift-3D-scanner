import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useToaster } from '@/hooks/useToaster'
import {
  useAddComment,
  useComments,
  useRemoveComment,
  useReply,
  useUpdateComment,
} from '@/services/comments/hooks'
import { useViewer } from '@/store/viewerSlice'
import { CommentError, type Comment } from '@/types/comment'
import { CommentForm } from './CommentForm'
import { CommentList } from './CommentList'
import { CommentRow } from './CommentRow'
import { DeleteDialog } from './DeleteDialog'

/** How much of the scan the open panel covers, with its margin, in pixels. */
export const PANEL_INSET = 372

const isGone = (error: unknown): error is CommentError =>
  error instanceof CommentError && error.reason === 'gone'

type CommentPanelProps = {
  /** Hides it and keeps what was typed. */
  hidden?: boolean
  onCancelDraft?: () => void
}

/** The comments on the right, where people write and change them. */
export function CommentPanel({ hidden = false, onCancelDraft }: CommentPanelProps) {
  const { panelOpen, setPanelOpen, selection, select, showComment, draft, endDraft } = useViewer()
  const count = useComments().data?.length ?? 0
  const add = useAddComment()
  const update = useUpdateComment()
  const remove = useRemoveComment()
  const reply = useReply()
  const toast = useToaster()
  const [posted, setPosted] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Comment | null>(null)
  const [writing, setWriting] = useState<string[]>([])
  const heading = useRef<HTMLHeadingElement>(null)
  const showButton = useRef<HTMLButtonElement>(null)
  const hideButton = useRef<HTMLButtonElement>(null)
  const pressed = useRef(false)
  const deleteButton = useRef<HTMLButtonElement | null>(null)

  async function change(request: Promise<unknown>, done: string) {
    await request
    toast(done)
  }

  async function post(text: string) {
    const comment = await add.mutateAsync({ ...draft!, text })
    // After a slow post, leave alone whatever the person is doing by now.
    if (useViewer.getState().draft === draft) {
      endDraft()
      select(comment.id)
      setPosted(comment.id)
    }
    toast(`Comment ${comment.number} posted`)
  }

  async function deleteComment({ id, number }: Comment) {
    try {
      await change(remove.mutateAsync(id), `Comment ${number} deleted`)
    } catch (error) {
      if (!isGone(error)) throw error
      toast(error.message)
    }
  }

  async function toggle({ id, number, status }: Comment) {
    const next = status === 'open' ? 'resolved' : 'open'
    try {
      await change(
        update.mutateAsync({ id, status: next }),
        `Comment ${number} ${next === 'open' ? 'reopened' : 'resolved'}`,
      )
    } catch (error) {
      // The row is gone, so it can't say this itself. An open form stays, and does.
      if (isGone(error)) toast(error.message)
      throw error
    }
  }

  const onWriting = useCallback((id: string, isWriting: boolean) => {
    setWriting((ids) => {
      if (ids.includes(id) === isWriting) return ids
      return isWriting ? [...ids, id] : ids.filter((other) => other !== id)
    })
  }, [])

  function setOpen(open: boolean) {
    setPanelOpen(open)
    pressed.current = true
  }

  // The button that was pressed is hidden now, so give focus to the other one.
  useEffect(() => {
    if (pressed.current) (panelOpen ? hideButton : showButton).current?.focus()
    pressed.current = false
  }, [panelOpen])

  return (
    <>
      <Button
        ref={showButton}
        variant="secondary"
        hidden={hidden || panelOpen}
        aria-expanded={false}
        onClick={() => setOpen(true)}
        className="material absolute top-3 right-3 rounded-full"
      >
        Comments ({count})
      </Button>
      <aside
        aria-label="Comments"
        hidden={hidden || !panelOpen}
        className="material absolute top-3 right-3 bottom-3 flex w-[360px] flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between gap-2 py-2 pr-2 pl-4">
          <h2 ref={heading} tabIndex={-1} className="text-[15px] font-semibold outline-none">
            Comments ({count})
          </h2>
          <Button
            ref={hideButton}
            variant="ghost"
            size="sm"
            aria-label="Hide comments"
            aria-expanded
            onClick={() => setOpen(false)}
          >
            Hide
          </Button>
        </div>
        <div data-scroll className="flex-1 overflow-auto overscroll-contain px-2 pb-2">
          <CommentList emptyHint="Click a spot on the scan to pin the first one." keep={writing}>
            {(comment, gone) => (
              <CommentRow
                key={comment.id}
                comment={comment}
                selection={selection?.id === comment.id ? selection : null}
                focused={posted === comment.id}
                gone={gone}
                onWriting={onWriting}
                onGoneClosed={() => heading.current?.focus()}
                onShow={() => showComment(comment)}
                onReply={(text) =>
                  change(reply.mutateAsync({ id: comment.id, text }), 'Reply posted')
                }
                onEdit={(text) =>
                  change(update.mutateAsync({ id: comment.id, text }), 'Changes saved')
                }
                onToggle={() => toggle(comment)}
                onDelete={(button) => {
                  deleteButton.current = button
                  setDeleting(comment)
                }}
              />
            )}
          </CommentList>
        </div>
        <div className="p-3 shadow-[0_-1px_0_var(--border)]">
          {draft ? (
            <CommentForm
              label="Comment"
              placeholder="What should the team check here?"
              submitLabel="Post comment"
              focusKey={draft}
              onSubmit={post}
              onCancel={() => {
                endDraft()
                onCancelDraft?.()
              }}
            />
          ) : (
            <p className="text-[13px] text-muted-foreground">
              Click a spot on the scan to pin a comment.
            </p>
          )}
        </div>
      </aside>
      {deleting && (
        <DeleteDialog
          number={deleting.number}
          onDelete={() => deleteComment(deleting)}
          onClose={() => setDeleting(null)}
          onClosed={() => {
            const button = deleteButton.current
            if (button?.isConnected) button.focus()
            else heading.current?.focus()
          }}
        />
      )}
    </>
  )
}
