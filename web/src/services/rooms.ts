import { useQuery, useQueryClient } from '@tanstack/react-query'
import { session } from '@/hooks/useAuthentication'
import { createRoomApi, statusOf } from '@/lib/axiosInstance'
import { useAuth } from '@/store/authSlice'
import type { HistoryEntry, Role } from '@/types/session'
import { usePolling } from './polling'
import { noticeIfAsleep } from './server'

export const roomApi = createRoomApi(session)

async function getHistory() {
  try {
    return (await roomApi.get<HistoryEntry[]>('/api/history')).data
  } catch (error) {
    if (statusOf(error) === 404) await session.renew() // ends the session if the room has closed
    throw error
  }
}

/** Who did what in the room, newest first. */
export function useHistory() {
  const client = useQueryClient()
  const { room, options } = usePolling()
  return useQuery({
    queryKey: ['history', room],
    queryFn: () => getHistory().catch((error) => noticeIfAsleep(client, error)),
    networkMode: 'always',
    ...options,
  })
}

/** The code for a role. Made once for each room, and used again after that. */
async function getInvite(role: Role) {
  const { invites, keepInvite } = useAuth.getState()
  const known = invites[role]
  if (known) return known
  const { code } = (await roomApi.post<{ code: string }>('/api/invites', { role })).data
  keepInvite(role, code)
  return code
}

/** The link that lets someone join with this role. */
export function useInviteLink(role: Role) {
  const client = useQueryClient()
  const roomId = useAuth((state) => state.session?.roomId)
  return useQuery({
    queryKey: ['invite', roomId, role],
    queryFn: () => getInvite(role).catch((error) => noticeIfAsleep(client, error)),
    select: (code) =>
      `${window.location.origin}${import.meta.env.BASE_URL}?invite=${encodeURIComponent(code)}`,
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
    networkMode: 'always',
  })
}
