import { useState } from 'react'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { CommentError } from '@/types/comment'

type DeleteDialogProps = {
  number: number
  /** The dialog stays open, and says so, if this rejects. */
  onDelete: () => Promise<unknown>
  onClose: () => void
  /** Called after it closes, to put focus back. */
  onClosed: () => void
}

/** Mount it to open it. Focus starts on the safe choice. */
export function DeleteDialog({ number, onDelete, onClose, onClosed }: DeleteDialogProps) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)

  async function remove() {
    if (busy) return
    setBusy(true)
    setFailed(null)
    try {
      await onDelete()
      onClose()
    } catch (error) {
      setFailed(error instanceof CommentError ? error.message : 'Couldn’t delete. Try again.')
      setBusy(false)
    }
  }

  return (
    // It can't be stopped any more, so the dialog stays until it is known how it ended.
    <AlertDialog open onOpenChange={() => !busy && onClose()}>
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          onClosed()
        }}
      >
        <AlertDialogTitle>Delete comment {number}?</AlertDialogTitle>
        <AlertDialogDescription>
          Its replies are deleted too. This can’t be undone.
        </AlertDialogDescription>
        <p role="alert" className="mt-2 text-sm text-destructive empty:hidden">
          {failed}
        </p>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="secondary" aria-disabled={busy}>
              Keep comment
            </Button>
          </AlertDialogCancel>
          {/* Not disabled while it waits, because that would take focus away. */}
          <Button variant="destructive" aria-disabled={busy} onClick={remove}>
            {busy ? 'Deleting…' : 'Delete comment'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
