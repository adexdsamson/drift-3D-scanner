import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useToaster } from '@/hooks/useToaster'
import { statusOf } from '@/lib/axiosInstance'
import { useInviteLink } from '@/services/rooms'
import { CommentError } from '@/types/comment'
import type { Role } from '@/types/session'

function whyNoLink(error: unknown) {
  if (statusOf(error) === 409) return 'This room has no more invites. Use an earlier link.'
  if (statusOf(error) === 429) return new CommentError('busy').message
  return 'Couldn’t make the link. Try again.'
}

/** Mount it to open it. The link is made here, so that the copy happens right at the click. */
export function InviteDialog({ onClose }: { onClose: () => void }) {
  const [role, setRole] = useState<Role>('Reviewer')
  const [copyFailed, setCopyFailed] = useState(false)
  const link = useInviteLink(role)
  const toast = useToaster()
  const field = useRef<HTMLInputElement>(null)
  const close = useRef<HTMLButtonElement>(null)

  async function copy() {
    try {
      await navigator.clipboard.writeText(link.data!)
    } catch {
      setCopyFailed(true)
      field.current?.select()
      return
    }
    toast(`${role} link copied`)
    onClose()
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          close.current?.focus()
        }}
      >
        <DialogTitle>Invite someone</DialogTitle>
        <DialogDescription>
          Anyone with the link joins this room with the role you pick. Rooms close after 7 days
          without activity.
        </DialogDescription>
        <div className="mt-4 grid justify-items-start gap-3">
          <SegmentedControl
            label="Role for this link"
            value={role}
            onValueChange={(next) => {
              setRole(next)
              setCopyFailed(false)
            }}
            options={[
              { value: 'Viewer', label: 'Viewer' },
              { value: 'Reviewer', label: 'Reviewer' },
            ]}
          />
          <input
            ref={field}
            readOnly
            aria-label="Invite link"
            value={link.data ?? ''}
            placeholder={link.isFetching ? 'Making the link…' : ''}
            onFocus={(event) => event.currentTarget.select()}
            className="h-9 w-full rounded-sm border border-input bg-card px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:text-base"
          />
          <p role="alert" className="text-sm text-destructive empty:hidden">
            {copyFailed
              ? 'Couldn’t copy. Select the link and copy it yourself.'
              : link.isError && !link.isFetching && whyNoLink(link.error)}
          </p>
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button ref={close} variant="secondary">
              Close
            </Button>
          </DialogClose>
          {link.isError ? (
            <Button disabled={link.isFetching} onClick={() => link.refetch()}>
              Try again
            </Button>
          ) : (
            <Button disabled={!link.data} onClick={copy}>
              Copy link
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
