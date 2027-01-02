import { create } from 'zustand'
import { apiUrl } from '@/lib/axiosInstance'
import { ROLES, type Role } from '@/types/session'

const STORAGE_KEY = 'drift.guest'
/** An invite that is not used yet. In this tab only, and a reload does not lose it. */
const INVITE_KEY = 'drift.invite'
/** A place in another room that the lead has not answered about. As the invite. */
const OFFER_KEY = 'drift.offer'

type InviteCodes = Partial<Record<Role, string>>
type Saved = { guestKey: string; invites: InviteCodes; role?: Role }
type TokenAnswer = { token: string; role: Role }
type GuestAnswer = TokenAnswer & { guestKey: string }

/** What the API says about this guest. `role` is the one in effect. */
type RoomSession = TokenAnswer & { guestId: string; roomId: string }

type AuthState = {
  /** Opens the room again. Whoever has it is this guest. */
  guestKey: string | null
  /** The full role at the last answer, also from an earlier visit. */
  savedRole: Role | null
  /** A place in another room, until the lead of this one says whether to take it. */
  offer: GuestAnswer | null
  /** The code of an invite that is still to be used. */
  invite: string | null
  /** Null until the API has answered. */
  session: RoomSession | null
  /** The role without "View as". */
  fullRole: Role | null
  /** The role to ask for, when it is not the full one. */
  viewAs: Role | undefined
  /** The links made for this room, to use again: a room has only 100. */
  invites: InviteCodes
  /** What went wrong with the room, until the person closes it. */
  notice: string | null
  setInvite: (code: string) => void
  /** The invite does not work. */
  refuseInvite: (notice: string) => void
  enter: (answer: GuestAnswer) => void
  /** The invite is used, but the key of this room stays until `enter`. */
  holdOffer: (offer: GuestAnswer) => void
  refuseOffer: () => void
  renewed: (answer: TokenAnswer, viewAs: Role | undefined) => void
  /** Forgets the room, its key and every invite. Comments are in this browser again. */
  leave: () => void
  /** The room has closed. An invite to another one can still be used. */
  closed: (notice: string) => void
  keepInvite: (role: Role, code: string) => void
  setNotice: (notice: string | null) => void
}

// Storage can be switched off or full. The room then lasts as long as the page.
function save(storage: () => Storage, key: string, value: string | null) {
  try {
    if (value === null) storage().removeItem(key)
    else storage().setItem(key, value)
  } catch {
    // See above.
  }
}

function load(storage: () => Storage, key: string) {
  try {
    return storage().getItem(key)
  } catch {
    return null
  }
}

const local = () => localStorage
const tab = () => sessionStorage

function readGuest(): Partial<Saved> {
  try {
    const saved: unknown = JSON.parse(load(local, STORAGE_KEY) ?? '')
    if (
      typeof saved === 'object' &&
      saved &&
      'guestKey' in saved &&
      typeof saved.guestKey === 'string'
    )
      return saved as Partial<Saved>
  } catch {
    // Nothing saved yet, or not JSON.
  }
  return {}
}

const saveGuest = (guest: Saved) => save(local, STORAGE_KEY, JSON.stringify(guest))

/** The ids in a token. Only the API can check it, so use them for what to show and nothing else. */
function idsIn(token: string): Pick<RoomSession, 'guestId' | 'roomId'> {
  const payload = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')
  return JSON.parse(atob(payload))
}

const sessionOf = ({ token, role }: TokenAnswer): RoomSession => {
  const { guestId, roomId } = idsIn(token)
  return { token, role, guestId, roomId }
}

/** Another tab can be in another room by now. Leaves that one alone. */
function forgetGuest(guestKey: string | null) {
  if (readGuest().guestKey === guestKey) save(local, STORAGE_KEY, null)
}

const NO_ROOM = {
  guestKey: null,
  invites: {},
  session: null,
  fullRole: null,
  savedRole: null,
  viewAs: undefined,
}

/**
 * The saved offer. One that can't be used is forgotten, as it has a key in it. Without a room of
 * their own there is nothing to lose, and so nothing to ask.
 */
function readOffer(guestKey: string | null): GuestAnswer | null {
  try {
    const offer = JSON.parse(load(tab, OFFER_KEY) ?? 'null') as GuestAnswer | null
    const isOther = typeof offer?.guestKey === 'string' && offer.guestKey !== guestKey
    if (guestKey && isOther && ROLES.includes(offer.role) && sessionOf(offer).roomId) return offer
  } catch {
    // Damaged.
  }
  save(tab, OFFER_KEY, null)
  return null
}

/** What was saved by an earlier visit. */
function saved() {
  if (!apiUrl()) return { guestKey: null, invites: {}, savedRole: null, invite: null, offer: null }
  const { guestKey = null, invites = {}, role: savedRole = null } = readGuest()
  return { guestKey, invites, savedRole, invite: load(tab, INVITE_KEY), offer: readOffer(guestKey) }
}

export const useAuth = create<AuthState>()((set, get) => ({
  ...saved(),
  session: null,
  fullRole: null,
  viewAs: undefined,
  notice: null,
  setInvite: (invite) => {
    save(tab, INVITE_KEY, invite)
    set({ invite })
  },
  refuseInvite: (notice) => {
    save(tab, INVITE_KEY, null)
    set({ invite: null, notice })
  },
  enter: ({ guestKey, ...answer }) => {
    // The same key is the same room, so its links still work.
    const invites = guestKey === get().guestKey ? get().invites : {}
    saveGuest({ guestKey, invites, role: answer.role })
    save(tab, INVITE_KEY, null)
    save(tab, OFFER_KEY, null)
    set({
      guestKey,
      savedRole: answer.role,
      offer: null,
      invites,
      invite: null,
      session: sessionOf(answer),
      fullRole: answer.role,
      viewAs: undefined,
      notice: null,
    })
  },
  holdOffer: (offer) => {
    save(tab, OFFER_KEY, JSON.stringify(offer))
    save(tab, INVITE_KEY, null)
    set({ invite: null, offer })
  },
  refuseOffer: () => {
    save(tab, OFFER_KEY, null)
    set({ offer: null })
  },
  renewed: (answer, viewAs) => {
    const session = sessionOf(answer)
    if (viewAs) return set({ session, viewAs })
    const { guestKey, invites } = get()
    if (guestKey && readGuest().guestKey === guestKey)
      saveGuest({ guestKey, invites, role: answer.role })
    set({ session, viewAs, fullRole: answer.role, savedRole: answer.role })
  },
  leave: () => {
    forgetGuest(get().guestKey)
    save(tab, INVITE_KEY, null)
    save(tab, OFFER_KEY, null)
    set({ ...NO_ROOM, invite: null, offer: null, notice: null })
  },
  closed: (notice) => {
    forgetGuest(get().guestKey)
    set({ ...NO_ROOM, notice })
  },
  keepInvite: (role, code) => {
    const { guestKey, savedRole } = get()
    if (!guestKey) return
    const invites = { ...get().invites, [role]: code }
    if (readGuest().guestKey === guestKey)
      saveGuest({ guestKey, invites, role: savedRole ?? undefined })
    set({ invites })
  },
  setNotice: (notice) => set({ notice }),
}))

/** True when the comments are those of a room, also while that room is still opening. */
export const isShared = ({ guestKey, invite }: Pick<AuthState, 'guestKey' | 'invite'>) =>
  guestKey !== null || invite !== null
