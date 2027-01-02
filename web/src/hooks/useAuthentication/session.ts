import { statusOf } from '@/lib/axiosInstance'
import { joinRoom, startSession } from '@/services/sessions'
import { useAuth } from '@/store/authSlice'
import { CommentError } from '@/types/comment'
import type { Role, Session } from '@/types/session'

const CLOSED =
  'This room has closed. Rooms close after 7 days without activity. New comments stay in this browser.'
const BAD_INVITE =
  'That invite doesn’t work. The room may have closed after 7 idle days. Ask for a new link.'
const OTHER_CLOSED = 'The other room has closed. You are still in your own room.'
const NO_PLACE = 'This room has no place for more guests.'

export const BUSY = new CommentError('busy').message

/** The request for a token that is running, and for which guest. */
let running: { guestKey: string; token: Promise<string> } | null = null

function ask(viewAs: Role | undefined) {
  const { guestKey } = useAuth.getState()
  if (!guestKey) return Promise.reject(new Error('Not in a room.'))
  // This guest may have gone to another room by the time the answer comes.
  const isStill = () => useAuth.getState().guestKey === guestKey

  const token = startSession(guestKey, viewAs)
    .then((answer) => {
      if (isStill()) useAuth.getState().renewed(answer, viewAs)
      return answer.token
    })
    .catch((error) => {
      // An unknown key and a closed room are both 404. Neither gets better.
      if (statusOf(error) === 404 && isStill()) lose()
      throw error
    })
    .finally(() => {
      if (running?.token === token) running = null
    })
  running = { guestKey, token }
  return token
}

/** The room has closed. If a place in another one is waiting, nothing is lost by taking it. */
function lose() {
  const { offer, enter, closed } = useAuth.getState()
  if (offer) enter(offer)
  else closed(CLOSED)
}

/**
 * Goes to the other room, which gives up this one for good. An offer can be days old, so this first
 * makes sure that the room is still there. Rejects if it can be tried again.
 */
export async function takeOffer() {
  const { offer, enter, refuseOffer, setNotice } = useAuth.getState()
  if (!offer) return
  // The lead can choose to stay before the answer comes.
  const isStill = () => useAuth.getState().offer === offer
  try {
    const answer = await startSession(offer.guestKey)
    if (isStill()) enter({ ...answer, guestKey: offer.guestKey })
  } catch (error) {
    if (!isStill()) return
    if (statusOf(error) !== 404) throw error
    refuseOffer()
    setNotice(OTHER_CLOSED)
  }
}

/** The running request, unless it is for a room that this guest has left. */
const runningNow = () =>
  running?.guestKey === useAuth.getState().guestKey ? running?.token : undefined

const renew = () => runningNow() ?? ask(useAuth.getState().viewAs)

/** This guest in this room. */
export const session: Session = {
  token: async () => useAuth.getState().session?.token ?? renew(),
  renew,
  get role() {
    return useAuth.getState().session?.role ?? 'Viewer'
  },
  get guest() {
    return useAuth.getState().guestKey
  },
}

/** Lowers the role in effect, or puts the full one back. */
export async function viewAs(role: Role) {
  // A renewal that ends later would put the old role back.
  while (runningNow()) await runningNow()?.catch(() => {})
  await ask(role === useAuth.getState().fullRole ? undefined : role)
}

/** Uses the invite if there is one, or the key from an earlier visit. Rejects if it can be tried again. */
export async function openRoom() {
  const { invite, enter, holdOffer, refuseInvite } = useAuth.getState()
  if (invite) {
    // Leaving forgets the invite. An answer that comes after that is for nobody.
    const isStill = () => useAuth.getState().invite === invite
    try {
      const answer = await joinRoom(invite, useAuth.getState().guestKey)
      if (!isStill()) return true
      // Read again: the old room can have closed in the meantime.
      const { guestKey, savedRole } = useAuth.getState()
      // Another key is another room. A lead's key can't be had again, so ask first. Ask also when
      // the role is not known.
      const canLose = savedRole === 'Viewer' || savedRole === 'Reviewer'
      if (!guestKey || guestKey === answer.guestKey || canLose) {
        enter(answer)
        return true
      }
      holdOffer(answer)
    } catch (error) {
      if (!isStill()) return true
      const status = statusOf(error)
      if (status === 409) refuseInvite(NO_PLACE)
      else if (status === 404 || status === 400) refuseInvite(BAD_INVITE)
      else throw error
    }
  }
  if (useAuth.getState().guestKey) {
    try {
      await renew()
    } catch (error) {
      if (statusOf(error) !== 404) throw error
    }
  }
  return true
}
