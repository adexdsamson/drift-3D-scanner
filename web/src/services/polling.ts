import type { Query } from '@tanstack/react-query'
import { statusOf } from '@/lib/axiosInstance'
import { isShared, useAuth } from '@/store/authSlice'
import { CommentError } from '@/types/comment'
import { useServer } from './server'

const POLL_EVERY = 10_000
/** The request limit counts by the minute. */
const AFTER_TOO_MANY = 60_000

const isTooMany = (error: unknown) =>
  statusOf(error) === 429 || (error instanceof CommentError && error.reason === 'busy')

// React Query stops an interval while the tab is hidden, and asks again when it is shown.
const refetchInterval = ({ state }: Pick<Query, 'state'>) =>
  isTooMany(state.error) ? AFTER_TOO_MANY : POLL_EVERY

/** How to ask for what is in the room, and what to call the room in a query key. */
export function usePolling() {
  const shared = useAuth(isShared)
  const roomId = useAuth((state) => state.session?.roomId)
  const awake = useServer().state === 'awake'
  if (!shared) return { room: 'browser', options: {} }
  return {
    room: roomId ?? 'opening',
    // The next poll is the retry.
    options: { enabled: awake && roomId !== undefined, refetchInterval, retry: false },
  }
}
