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
    <AlertDialog open onOpenChange={onClose}>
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
            <Button variant="secondary">Keep comment</Button>
          </AlertDialogCancel>
          <Button variant="destructive" disabled={busy} onClick={remove}>
            Delete comment
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
