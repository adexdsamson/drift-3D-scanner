import { useQuery, type QueryClient } from '@tanstack/react-query'
import { apiUrl, isUnreachable, publicApi, statusOf } from '@/lib/axiosInstance'

const KEY = ['health']
const WAIT_FOR = 120_000
const ASK_EVERY = 5_000
/** After it gave up, or was refused. The request limit counts by the minute. */
const LOOK_AGAIN_EVERY = 60_000
/** A check that was fine this recently is not done again. */
const TRUST_FOR = 10_000

const pause = (time: number) => new Promise((done) => setTimeout(done, time))

/** Resolves when the server and its database answer. A free host needs about a minute to start. */
async function waitForServer({ signal }: { signal: AbortSignal }) {
  const end = Date.now() + WAIT_FOR
  for (;;) {
    try {
      await publicApi.get('/health', { signal })
      return true
    } catch (error) {
      // Asking on would keep the address over the request limit.
      if (signal.aborted || statusOf(error) === 429 || Date.now() + ASK_EVERY > end) throw error
    }
    await pause(ASK_EVERY)
    signal.throwIfAborted()
  }
}

/** Whether the API answers. `none` is an app without one. */
export function useServer() {
  const enabled = apiUrl() !== undefined
  const health = useQuery({
    queryKey: KEY,
    queryFn: waitForServer,
    enabled,
    retry: false,
    staleTime: Infinity,
    gcTime: Infinity,
    networkMode: 'always',
    refetchInterval: ({ state }) => (state.status === 'error' ? LOOK_AGAIN_EVERY : false),
  })
  const state = !enabled
    ? 'none'
    : health.isFetching || health.isPending
      ? 'waking'
      : health.isError
        ? statusOf(health.error) === 429
          ? 'busy'
          : 'offline'
        : 'awake'
  return { state, retry: () => void health.refetch() } as const
}

/** Passes the error on. If no answer came, it also starts the wait for the server. */
export function noticeIfAsleep(client: QueryClient, error: unknown): never {
  const checked = client.getQueryState(KEY)?.dataUpdatedAt ?? 0
  // Without the pause, a call that always fails on a healthy server would run without end.
  if (isUnreachable(error) && Date.now() - checked > TRUST_FOR) {
    void client.refetchQueries({ queryKey: KEY }, { cancelRefetch: false })
  }
  throw error
}
