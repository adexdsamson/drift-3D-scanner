import { statusOf } from '@/lib/axiosInstance'
import { joinRoom, startSession } from '@/services/sessions'
import { useAuth } from '@/store/authSlice'
import { CommentError } from '@/types/comment'
import type { Role, Session } from '@/types/session'

const CLOSED =
  'This room has closed. Rooms close after 7 days without activity. New comments stay in this browser.'
const BAD_INVITE =
  'That invite doesn’t work. The room may have closed after 7 idle days. Ask for a new link.'
const NO_PLACE = 'This room has no place for more guests.'

export const BUSY = new CommentError('busy').message

/** The request for a token that is running. There is never more than one. */
let running: Promise<string> | null = null

function ask(viewAs: Role | undefined) {
  const { guestKey } = useAuth.getState()
  if (!guestKey) return Promise.reject(new Error('Not in a room.'))
  // This guest may have gone to another room by the time the answer comes.
  const isStill = () => useAuth.getState().guestKey === guestKey

  running = startSession(guestKey, viewAs)
    .then((answer) => {
      if (isStill()) useAuth.getState().renewed(answer, viewAs)
      return answer.token
    })
    .catch((error) => {
      // An unknown key and a closed room are both 404. Neither gets better.
      if (statusOf(error) === 404 && isStill()) useAuth.getState().leave(CLOSED)
      throw error
    })
    .finally(() => {
      running = null
    })
  return running
}

const renew = () => running ?? ask(useAuth.getState().viewAs)

/** This guest in this room. */
export const session: Session = {
  token: async () => useAuth.getState().session?.token ?? renew(),
  renew,
  get role() {
    return useAuth.getState().session?.role ?? 'Viewer'
  },
}

/** Lowers the role in effect, or puts the full one back. */
export async function viewAs(role: Role) {
  // A renewal that ends later would put the old role back.
  while (running) await running.catch(() => {})
  await ask(role === useAuth.getState().fullRole ? undefined : role)
}

/** Uses the invite if there is one, or the key from an earlier visit. Rejects if it can be tried again. */
export async function openRoom() {
  const { invite, guestKey, enter, refuseInvite } = useAuth.getState()
  if (invite) {
    try {
      enter(await joinRoom(invite, guestKey))
      return true
    } catch (error) {
      const status = statusOf(error)
      if (status === 409) refuseInvite(NO_PLACE)
      else if (status === 404 || status === 400) refuseInvite(BAD_INVITE)
      else throw error
    }
  }
  if (guestKey) {
    try {
      await renew()
    } catch (error) {
      if (statusOf(error) !== 404) throw error
    }
  }
  return true
}
