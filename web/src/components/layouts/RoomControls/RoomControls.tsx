import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useAuthentication } from '@/hooks/useAuthentication'
import { isShared, useAuth } from '@/store/authSlice'
import { ROLES } from '@/types/session'
import { InviteDialog } from './InviteDialog'
import { useHasRoomControls } from './useHasRoomControls'

/** Top right: start a room, or "View as" and the invites of the room this guest is in. */
export function RoomControls() {
  const { server, start, viewAs } = useAuthentication()
  const session = useAuth((state) => state.session)
  const fullRole = useAuth((state) => state.fullRole)
  const shared = useAuth(isShared)
  const [inviting, setInviting] = useState(false)

  if (!useHasRoomControls()) return null
  return (
    <section
      aria-label="Room"
      className="material absolute top-3 right-3 flex min-h-[52px] items-center gap-3 px-3 py-2"
    >
      {!shared && (
        <Button
          disabled={server.state !== 'awake' || start.isPending}
          onClick={() => start.mutate()}
        >
          {start.isPending ? 'Starting…' : 'Start a room'}
        </Button>
      )}
      {session && fullRole && (
        <>
          <span aria-hidden className="text-[13px] text-muted-foreground">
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
      {inviting && session?.role === 'Lead' && <InviteDialog onClose={() => setInviting(false)} />}
    </section>
  )
}
