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
import { BUSY, takeOffer } from '@/hooks/useAuthentication'
import { statusOf } from '@/lib/axiosInstance'
import { useAuth } from '@/store/authSlice'

const LOST =
  'Only this browser can open your room as lead. If you go, you can’t come back as lead, and nobody else can invite people or delete comments.'

/** Mount it to open it. Focus starts on the safe choice. */
function LoseRoomDialog(props: {
  title: string
  body: string
  stay: string
  go: string
  onStay: () => void
  onGo: () => void
  busy?: boolean
  failed?: string | null
  /** Called after it closes, to put focus somewhere. */
  onClosed?: () => void
}) {
  return (
    <AlertDialog open onOpenChange={props.onStay}>
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          if (!props.onClosed) return
          event.preventDefault()
          props.onClosed()
        }}
      >
        <AlertDialogTitle>{props.title}</AlertDialogTitle>
        <AlertDialogDescription>{props.body}</AlertDialogDescription>
        <p role="alert" className="mt-2 text-sm text-destructive empty:hidden">
          {props.failed}
        </p>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="secondary">{props.stay}</Button>
          </AlertDialogCancel>
          {/* Not disabled while it waits, because that would take focus away. */}
          <Button variant="destructive" aria-disabled={props.busy} onClick={props.onGo}>
            {props.go}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function LeaveRoomDialog(props: {
  onStay: () => void
  onLeave: () => void
  onClosed: () => void
}) {
  return (
    <LoseRoomDialog
      title="Leave this room?"
      body={LOST}
      stay="Stay in the room"
      go="Leave room"
      onStay={props.onStay}
      onGo={props.onLeave}
      onClosed={props.onClosed}
    />
  )
}

/** Asks a lead who opened the invite of another room. */
export function SwitchRoomDialog() {
  const offer = useAuth((state) => state.offer)
  // Not before the lead's own room has answered: if it has closed, there is nothing to ask.
  const isOpen = useAuth((state) => state.session !== null)
  const refuseOffer = useAuth((state) => state.refuseOffer)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)

  async function go() {
    if (busy) return
    setBusy(true)
    setFailed(null)
    await takeOffer().catch((error: unknown) =>
      setFailed(statusOf(error) === 429 ? BUSY : 'Couldn’t open the other room. Try again.'),
    )
    setBusy(false)
  }

  if (!offer || !isOpen) return null
  return (
    <LoseRoomDialog
      title="Go to the other room?"
      body={`This invite is for another room, and a browser keeps one room at a time. ${LOST}`}
      stay="Stay in my room"
      go="Go to the other room"
      busy={busy}
      failed={failed}
      onStay={() => {
        setFailed(null)
        refuseOffer()
      }}
      onGo={go}
    />
  )
}
