import { useCallback, useEffect, useRef, useState } from 'react'
import { Tabs } from 'radix-ui'
import { HistoryPanel } from '@/components/layouts/HistoryPanel/HistoryPanel'
import { Button } from '@/components/ui/button'
import { SegmentedTabs } from '@/components/ui/segmented-control'
import { useToaster } from '@/hooks/useToaster'
import { apiUrl } from '@/lib/axiosInstance'
import { useAccess } from '@/services/comments/access'
import {
  useAddComment,
  useComments,
  useRemoveComment,
  useReply,
  useUpdateComment,
} from '@/services/comments/hooks'
import { isShared, useAuth } from '@/store/authSlice'
import { useViewer, type PanelTab } from '@/store/viewerSlice'
import { cn } from '@/lib/utils'
import { CommentError, type Comment } from '@/types/comment'
import { CommentForm } from './CommentForm'
import { CommentList } from './CommentList'
import { CommentRow } from './CommentRow'
import { DeleteDialog } from './DeleteDialog'

/** How much of the scan the open panel covers, with its margin, in pixels. */
export const PANEL_INSET = 372

const REFUSED = new CommentError('refused').message

const roomNow = () => useAuth.getState().session?.roomId

const isGone = (error: unknown): error is CommentError =>
  error instanceof CommentError && error.reason === 'gone'

type CommentPanelProps = {
  /** Hides it and keeps what was typed. */
  hidden?: boolean
  /** Leaves room for the controls above it. */
  lowered?: boolean
  onCancelDraft?: () => void
}

/** The comments on the right, where people write and change them. */
export function CommentPanel({
  hidden = false,
  lowered = false,
  onCancelDraft,
}: CommentPanelProps) {
  const { panelOpen, setPanelOpen, selection, select, showComment, draft, endDraft } = useViewer()
  const panelTab = useViewer((state) => state.panelTab)
  const setPanelTab = useViewer((state) => state.setPanelTab)
  const shared = useAuth(isShared)
  const opening = useAuth((state) => isShared(state) && !state.session)
  const access = useAccess()
  const tab: PanelTab = shared ? panelTab : 'comments'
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
    const room = roomNow()
    try {
      await change(remove.mutateAsync(id), `Comment ${number} deleted`)
    } catch (error) {
      if (!isGone(error)) throw error
      // Or the room has closed, which has its own notice.
      if (roomNow() === room) toast(error.message)
    }
  }

  async function toggle({ id, number, status }: Comment) {
    const next = status === 'open' ? 'resolved' : 'open'
    const room = roomNow()
    try {
      await change(
        update.mutateAsync({ id, status: next }),
        `Comment ${number} ${next === 'open' ? 'reopened' : 'resolved'}`,
      )
    } catch (error) {
      // The row is gone, so it can't say this itself. An open form stays, and does.
      if (isGone(error) && roomNow() === room) toast(error.message)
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
        className={cn('material absolute right-3 rounded-full', lowered ? 'top-[76px]' : 'top-3')}
      >
        Comments ({count})
      </Button>
      <aside
        aria-label="Comments"
        hidden={hidden || !panelOpen}
        className={cn(
          'material absolute right-3 bottom-3 w-[360px] overflow-hidden',
          lowered ? 'top-[76px]' : 'top-3',
        )}
      >
        <Tabs.Root
          value={tab}
          onValueChange={(next) => setPanelTab(next as PanelTab)}
          className="flex h-full flex-col"
        >
          <div className="flex items-center justify-between gap-2 py-2 pr-2 pl-4">
            <h2
              ref={heading}
              tabIndex={-1}
              className={cn('text-[15px] font-semibold outline-none', shared && 'sr-only')}
            >
              Comments ({count})
            </h2>
            {shared && (
              <SegmentedTabs
                label="Panel"
                options={[
                  { value: 'comments', label: `Comments (${count})` },
                  { value: 'history', label: 'History' },
                ]}
              />
            )}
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
          {/* Both hidden, not removed, when the history shows: people can be writing in them. */}
          <Tabs.Content
            forceMount
            value="comments"
            tabIndex={-1}
            data-scroll
            hidden={tab !== 'comments'}
            className="flex-1 overflow-auto overscroll-contain px-2 pb-2 outline-none"
          >
            <CommentList
              emptyHint={
                access.add
                  ? 'Click a spot on the scan to pin the first one.'
                  : 'Comments from the team will show here.'
              }
              keep={writing}
            >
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
                  onReply={
                    access.add
                      ? (text) =>
                          change(reply.mutateAsync({ id: comment.id, text }), 'Reply posted')
                      : undefined
                  }
                  onEdit={
                    access.edit(comment)
                      ? (text) =>
                          change(update.mutateAsync({ id: comment.id, text }), 'Changes saved')
                      : undefined
                  }
                  onToggle={access.resolve(comment) ? () => toggle(comment) : undefined}
                  onDelete={
                    access.remove
                      ? (button) => {
                          deleteButton.current = button
                          setDeleting(comment)
                        }
                      : undefined
                  }
                />
              )}
            </CommentList>
          </Tabs.Content>
          <Tabs.Content
            value="history"
            className="flex-1 overflow-auto overscroll-contain px-2 pb-2 outline-none"
          >
            {panelOpen && !hidden && <HistoryPanel />}
          </Tabs.Content>
          <div hidden={tab !== 'comments'} className="p-3 shadow-[0_-1px_0_var(--border)]">
            {draft ? (
              <CommentForm
                label="Comment"
                placeholder="What should the team check here?"
                submitLabel="Post comment"
                focusKey={draft}
                closedReason={access.add ? undefined : REFUSED}
                onSubmit={post}
                onCancel={() => {
                  endDraft()
                  onCancelDraft?.()
                }}
              />
            ) : (
              <p className="text-[13px] text-muted-foreground">
                {opening
                  ? 'Opening the room.'
                  : access.add
                    ? 'Click a spot on the scan to pin a comment.'
                    : 'You can look around and read comments. To add one, ask the lead for a reviewer link.'}
                {!shared &&
                  apiUrl() &&
                  ' These comments stay in this browser. A room starts with its own.'}
              </p>
            )}
          </div>
        </Tabs.Root>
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
