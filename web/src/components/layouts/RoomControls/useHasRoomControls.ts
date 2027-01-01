import { apiUrl } from '@/lib/axiosInstance'
import { isShared, useAuth } from '@/store/authSlice'

/** Whether there is anything in RoomControls. A new guest has nothing until the room opens. */
export function useHasRoomControls() {
  const shared = useAuth(isShared)
  const inRoom = useAuth((state) => state.guestKey !== null)
  return apiUrl() !== undefined && (!shared || inRoom)
}
