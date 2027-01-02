import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useAuthentication } from '@/hooks/useAuthentication'
import { useToaster } from '@/hooks/useToaster'
import { isShared, useAuth } from '@/store/authSlice'
import { ROLES } from '@/types/session'
import { InviteDialog } from './InviteDialog'
import { LeaveRoomDialog } from './RoomDialogs'
import { useHasRoomControls } from './useHasRoomControls'

/** Top right: start a room, or "View as" and the invites of the room this guest is in. */
export function RoomControls() {
  const { server, start, viewAs } = useAuthentication()
  const session = useAuth((state) => state.session)
  const fullRole = useAuth((state) => state.fullRole)
  const shared = useAuth(isShared)
  const savedRole = useAuth((state) => state.savedRole)
  const leave = useAuth((state) => state.leave)
  const toast = useToaster()
  const [inviting, setInviting] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const bar = useRef<HTMLElement>(null)
  const leaveButton = useRef<HTMLButtonElement>(null)
  const guestKey = useAuth((state) => state.guestKey)
  const [askedAs, setAskedAs] = useState(guestKey)
  // The room closed, or it is another one. An open question was about the old one.
  if (askedAs !== guestKey) {
    setAskedAs(guestKey)
    setLeaving(false)
    setInviting(false)
  }
  const canLose = savedRole === 'Viewer' || savedRole === 'Reviewer'

  function leaveNow() {
    leave()
    toast('You left the room')
    bar.current?.focus() // the button that was pressed goes away
  }

  if (!useHasRoomControls()) return null
  return (
    <section
      ref={bar}
      tabIndex={-1}
      aria-label="Room"
      className="material absolute top-3 right-3 flex min-h-[52px] items-center gap-3 px-3 py-2 outline-none"
    >
      {!shared && (
        <Button
          disabled={server.state !== 'awake' || start.isPending}
          onClick={() => start.mutate()}
        >
          {start.isPending ? 'Starting…' : 'Start a room'}
        </Button>
      )}
      {session && fullRole && fullRole !== 'Viewer' && (
        <>
          <span aria-hidden className="text-[13px] text-muted-foreground max-[960px]:hidden">
            View as
          </span>
          <SegmentedControl
            label="View as"
            value={viewAs.isPending ? viewAs.variables : session.role}
            onValueChange={(role) => viewAs.mutate(role)}
            options={ROLES.map((role) => ({
              value: role,
              label: role,
              disabled: ROLES.indexOf(role) > ROLES.indexOf(fullRole),
            }))}
          />
          {session.role === 'Lead' && <Button onClick={() => setInviting(true)}>Invite</Button>}
        </>
      )}
      {shared && (
        <Button
          ref={leaveButton}
          variant="ghost"
          className="px-2"
          onClick={() => (canLose ? leaveNow() : setLeaving(true))}
        >
          Leave room
        </Button>
      )}
      {leaving && shared && (
        <LeaveRoomDialog
          onStay={() => setLeaving(false)}
          onLeave={leaveNow}
          onClosed={() => (leaveButton.current ?? bar.current)?.focus()}
        />
      )}
      {inviting && session?.role === 'Lead' && <InviteDialog onClose={() => setInviting(false)} />}
    </section>
  )
}
