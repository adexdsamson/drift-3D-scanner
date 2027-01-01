import { create } from 'zustand'
import { apiUrl } from '@/lib/axiosInstance'
import type { Role } from '@/types/session'

const STORAGE_KEY = 'drift.guest'
/** An invite that is not used yet. In this tab only, and a reload does not lose it. */
const INVITE_KEY = 'drift.invite'

type InviteCodes = Partial<Record<Role, string>>
type Saved = { guestKey: string; invites: InviteCodes }
type TokenAnswer = { token: string; role: Role }

/** What the API says about this guest. `role` is the one in effect. */
type RoomSession = TokenAnswer & { guestId: string; roomId: string }

type AuthState = {
  /** Opens the room again. Whoever has it is this guest. */
  guestKey: string | null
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
  enter: (answer: TokenAnswer & { guestKey: string }) => void
  renewed: (answer: TokenAnswer, viewAs: Role | undefined) => void
  /** The room is gone. Comments are in this browser again. */
  leave: (notice: string) => void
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

/** What was saved by an earlier visit. */
function saved() {
  if (!apiUrl()) return { guestKey: null, invites: {}, invite: null }
  const { guestKey = null, invites = {} } = readGuest()
  return { guestKey, invites, invite: load(tab, INVITE_KEY) }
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
    saveGuest({ guestKey, invites })
    save(tab, INVITE_KEY, null)
    set({
      guestKey,
      invites,
      invite: null,
      session: sessionOf(answer),
      fullRole: answer.role,
      viewAs: undefined,
      notice: null,
    })
  },
  renewed: (answer, viewAs) =>
    set(({ fullRole }) => ({
      session: sessionOf(answer),
      viewAs,
      fullRole: viewAs ? fullRole : answer.role,
    })),
  leave: (notice) => {
    // Another tab can be in another room by now. Leave that one alone.
    if (readGuest().guestKey === get().guestKey) save(local, STORAGE_KEY, null)
    set({ guestKey: null, invites: {}, session: null, fullRole: null, viewAs: undefined, notice })
  },
  keepInvite: (role, code) => {
    const { guestKey } = get()
    if (!guestKey) return
    const invites = { ...get().invites, [role]: code }
    if (readGuest().guestKey === guestKey) saveGuest({ guestKey, invites })
    set({ invites })
  },
  setNotice: (notice) => set({ notice }),
}))

/** True when the comments are those of a room, also while that room is still opening. */
export const isShared = ({ guestKey, invite }: Pick<AuthState, 'guestKey' | 'invite'>) =>
  guestKey !== null || invite !== null
