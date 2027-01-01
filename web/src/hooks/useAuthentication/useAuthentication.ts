import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { statusOf } from '@/lib/axiosInstance'
import { createRoom } from '@/services/sessions'
import { noticeIfAsleep, useServer } from '@/services/server'
import { isShared, useAuth } from '@/store/authSlice'
import { BUSY, openRoom, viewAs } from './session'

const NO_ROOMS = 'No new rooms left today. Try again tomorrow.'

/** Two limits answer 429. Only the one on new rooms says why. */
function whyNoRoom(error: unknown) {
  if (statusOf(error) !== 429) return 'Couldn’t start a room. Try again.'
  return isAxiosError(error) && error.response?.data?.detail ? NO_ROOMS : BUSY
}

/** The guest's place in a room: opens it, starts one, and changes the role in effect. */
export function useAuthentication() {
  const client = useQueryClient()
  const server = useServer()
  const session = useAuth((state) => state.session)
  const shared = useAuth(isShared)
  const { enter, setNotice } = useAuth.getState()

  // A query, and not an effect: two components, or StrictMode, then still join once.
  const opening = useQuery({
    queryKey: ['session'],
    queryFn: () => openRoom().catch((error) => noticeIfAsleep(client, error)),
    enabled: server.state === 'awake' && shared && !session,
    retry: false,
    networkMode: 'always',
  })

  const start = useMutation({
    mutationFn: () => createRoom().catch((error) => noticeIfAsleep(client, error)),
    networkMode: 'always',
    onMutate: () => setNotice(null),
    onSuccess: enter,
    onError: (error) => setNotice(whyNoRoom(error)),
  })

  const change = useMutation({
    mutationFn: viewAs,
    networkMode: 'always',
    onMutate: () => setNotice(null),
    onError: (error) => {
      // A closed room has its own notice by now.
      if (statusOf(error) === 429) setNotice(BUSY)
      else if (statusOf(error) !== 404) setNotice('Couldn’t change the role. Try again.')
    },
  })

  const failed = shared && !session && opening.isError && !opening.isFetching
  return {
    server,
    /** Why the room did not open, if it can be tried again. */
    openError: !failed
      ? null
      : statusOf(opening.error) === 429
        ? BUSY
        : 'Couldn’t open the room. Try again.',
    openAgain: () => void opening.refetch(),
    start,
    viewAs: change,
  }
}
