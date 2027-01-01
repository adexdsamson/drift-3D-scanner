import { apiUrl } from '@/lib/axiosInstance'
import { isShared, useAuth } from '@/store/authSlice'

/** Whether there is anything for this person in RoomControls. A viewer has nothing. */
export function useHasRoomControls() {
  const shared = useAuth(isShared)
  const fullRole = useAuth((state) => state.fullRole)
  if (!apiUrl()) return false
  return !shared || (fullRole !== null && fullRole !== 'Viewer')
}
