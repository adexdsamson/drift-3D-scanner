import { publicApi } from '@/lib/axiosInstance'
import type { Role } from '@/types/session'

type SessionAnswer = { token: string; role: Role }
type GuestAnswer = SessionAnswer & { guestKey: string }

// How a person gets a token, so these calls send none.

export const createRoom = async () => (await publicApi.post<GuestAnswer>('/api/rooms')).data

/** With a key from the same room, the guest stays who they are. */
export const joinRoom = async (code: string, guestKey: string | null) =>
  (await publicApi.post<GuestAnswer>('/api/rooms/join', { code, guestKey: guestKey ?? undefined }))
    .data

export const startSession = async (guestKey: string, viewAs?: Role) =>
  (await publicApi.post<SessionAnswer>('/api/sessions', { guestKey, viewAs })).data
