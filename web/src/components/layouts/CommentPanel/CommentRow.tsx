import { useEffect, useRef, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Pin } from '@/components/ui/pin'
import { scrollToRow } from '@/lib/scroll'
import { when } from '@/lib/when'
import { cn } from '@/lib/utils'
import { CommentError, type Comment, type RequestId } from '@/types/comment'
import { CommentForm } from './CommentForm'
import type { Gone } from './CommentList'

const WHY_GONE: Record<Gone, string> = {
  deleted: new CommentError('gone').message,
  moved: 'You are no longer in this comment’s room. Your text is still here.',
}
const REFUSED = new CommentError('refused').message

/** The open form. A new object each time, to tell one from the next. */
type Mode = { form: 'edit' | 'reply' }

type CommentRowProps = {
  comment: Comment
  /** Set when this comment is the chosen one. A new object scrolls to it again. */
  selection?: object | null
  /** Takes focus when this becomes true. */
  focused?: boolean
  /** The comment is not in the list. The row is only here for what is typed in its form. */
  gone?: Gone
  /** Tells when a form opens and closes. Keep the function the same between renders. */
  onWriting?: (id: string, writing: boolean) => void
  /** The form of a comment that is gone was closed, and the row goes away. */
  onGoneClosed?: () => void
  /** Out of sight, but it keeps its state. */
  hidden?: boolean
  onShow: () => void
  /**
   * Leave any of these out to hide its button. The forms stay open if they reject, and if one is
   * left out while its form is open.
   */
  onReply?: (text: string, requestId: RequestId) => Promise<unknown>
  onEdit?: (text: string) => Promise<unknown>
  onToggle?: () => Promise<unknown>
  /** Gets the button, so that focus can go back to it. */
  onDelete?: (button: HTMLButtonElement) => void
}

/** One comment with its replies. */
export function CommentRow({
  comment,
  selection = null,
  focused = false,
  gone,
  onWriting,
  onGoneClosed,
  hidden,
  onShow,
  onReply,
  onEdit,
  onToggle,
  onDelete,
}: CommentRowProps) {
  const row = useRef<HTMLElement>(null)
  const text = useRef<HTMLButtonElement>(null)
  const [mode, setMode] = useState<Mode | null>(null)
  const [focusText, setFocusText] = useState(false)
  const resolved = comment.status === 'resolved'

  useEffect(() => {
    if (selection) scrollToRow(row.current!)
  }, [selection])

  useEffect(() => {
    if (focused) text.current?.focus()
  }, [focused])

  const writing = mode !== null
  useEffect(() => onWriting?.(comment.id, writing), [onWriting, comment.id, writing])

  // The form that had focus is gone, so give focus to the text.
  useEffect(() => {
    if (focusText && !mode && !gone) text.current?.focus()
  }, [focusText, mode, gone])

  function open(form: Mode['form']) {
    setMode({ form })
    setFocusText(true)
  }
  function cancel() {
    setMode(null)
    if (gone) onGoneClosed?.()
  }
  // A slow request must not close a form that was opened after it.
  const closeThis = () => setMode((current) => (current === mode ? null : current))
  // A form stays when the role changes, or what was typed in it would be lost.
  const mayWrite = mode?.form === 'edit' ? onEdit : onReply
  const closedReason = gone ? WHY_GONE[gone] : mayWrite ? undefined : REFUSED

  return (
    <article
      ref={row}
      hidden={hidden}
      aria-label={`Comment ${comment.number} by ${comment.authorName}`}
      data-selected={Boolean(selection)}
      className="group/row grid grid-cols-[28px_minmax(0,1fr)] gap-3 rounded-sm px-2 py-3 not-first:shadow-[0_-1px_0_var(--border)] data-[selected=true]:bg-secondary data-[selected=true]:shadow-none"
    >
      <Pin status={comment.status} number={comment.number} />
      <div>
        <RowHead name={comment.authorName} createdAt={comment.createdAt}>
          {resolved && (
            <span className="ml-auto text-[13px] font-semibold text-success">Resolved</span>
          )}
        </RowHead>
        {mode?.form === 'edit' ? (
          <CommentForm
            label="Edit comment"
            submitLabel="Save changes"
            busyLabel="Saving…"
            failedMessage="Couldn’t save. Your text is still here. Try again."
            cancelledMessage="Couldn’t save the changes that you cancelled."
            initialText={comment.text}
            closedReason={closedReason}
            onSubmit={(next) => onEdit!(next).then(closeThis)}
            onCancel={cancel}
          />
        ) : (
          <button
            ref={text}
            type="button"
            title="Show this spot in the scan"
            onClick={onShow}
            className="block w-full cursor-pointer rounded-sm py-0.5 text-left text-[15px] leading-[22px] wrap-anywhere whitespace-pre-wrap outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
          >
            {comment.text}
          </button>
        )}
        {comment.replies.map((reply) => (
          <div
            key={reply.id}
            className="mt-2 rounded-sm bg-secondary px-3 py-2 text-sm wrap-anywhere whitespace-pre-wrap group-data-[selected=true]/row:bg-card"
          >
            <RowHead name={reply.authorName} createdAt={reply.createdAt} />
            {reply.text}
          </div>
        ))}
        {mode?.form === 'reply' && (
          <div className="mt-2">
            <CommentForm
              label="Reply"
              placeholder="Add a reply"
              submitLabel="Post reply"
              cancelledMessage="Couldn’t post the reply that you cancelled."
              closedReason={closedReason}
              onSubmit={(next, requestId) => onReply!(next, requestId).then(closeThis)}
              onCancel={cancel}
            />
          </div>
        )}
        {!mode && (
          <div className="mt-1 -ml-2 flex flex-wrap gap-1 empty:hidden">
            {onReply && <RowButton onClick={() => open('reply')}>Reply</RowButton>}
            {onToggle && <ToggleButton resolved={resolved} onToggle={onToggle} />}
            {onEdit && <RowButton onClick={() => open('edit')}>Edit</RowButton>}
            {onDelete && (
              <RowButton
                className="text-destructive hover:text-destructive"
                onClick={(event) => onDelete(event.currentTarget)}
              >
                Delete
              </RowButton>
            )}
          </div>
        )}
      </div>
    </article>
  )
}

function RowHead({
  name,
  createdAt,
  children,
}: {
  name: string
  createdAt: string
  children?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-2">
      <span className="text-[15px] font-semibold">{name}</span>
      <time
        dateTime={createdAt}
        title={new Date(createdAt).toLocaleString()}
        className="text-[13px] text-muted-foreground"
      >
        {when(createdAt)}
      </time>
      {children}
    </div>
  )
}

function RowButton({ className, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      className={cn(
        'px-2 text-primary hover:text-primary group-data-[selected=true]/row:hover:bg-card',
        className,
      )}
      {...props}
    />
  )
}

function ToggleButton({
  resolved,
  onToggle,
}: {
  resolved: boolean
  onToggle: () => Promise<unknown>
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const verb = resolved ? 'reopen' : 'resolve'

  async function toggle() {
    if (busy) return
    setBusy(true)
    setFailed(null)
    await onToggle().catch((error: unknown) =>
      setFailed(error instanceof CommentError ? error.message : `Couldn’t ${verb}. Try again.`),
    )
    setBusy(false)
  }

  return (
    <>
      {/* Not disabled while it waits, because that would take focus away. */}
      <RowButton aria-busy={busy} onClick={toggle}>
        {resolved ? 'Reopen' : 'Resolve'}
      </RowButton>
      <p
        role="alert"
        className="order-last basis-full px-2 text-[13px] text-destructive empty:hidden"
      >
        {failed}
      </p>
    </>
  )
}
