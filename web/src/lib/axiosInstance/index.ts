import axios, { isAxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from 'axios'
import type { Session } from '@/types/session'

/** The address of the API, set when the app is built. Without it, comments stay in this browser. */
export const apiUrl = (): string | undefined => import.meta.env.VITE_API_URL || undefined

/** The status of a refused call. Undefined when no answer came. */
export const statusOf = (error: unknown) =>
  isAxiosError(error) ? error.response?.status : undefined

/** No answer from the API itself. A host that is starting it can answer 502 to 504. */
export const isUnreachable = (error: unknown) =>
  isAxiosError(error) && (!error.response || [502, 503, 504].includes(error.response.status))

function createApi() {
  const api = axios.create({ timeout: 20_000 })
  api.interceptors.request.use((config) => ({ ...config, baseURL: apiUrl() }))
  return api
}

/** For the calls that need no token: a 401 there is never renewed. */
export const publicApi = createApi()

type Config = InternalAxiosRequestConfig & {
  renewed?: boolean
  /** Who asked. */
  guest?: string | null
}

/**
 * Sends the token. After a 401 it gets a new token and tries again, once. Not if this guest went to
 * another room by then: the request would change that room.
 */
export function createRoomApi(session: Session): AxiosInstance {
  const api = createApi()

  api.interceptors.request.use(async (config: Config) => {
    if (config.renewed) return config
    config.guest = session.guest
    config.headers.set('Authorization', `Bearer ${await session.token()}`)
    return config
  })

  api.interceptors.response.use(undefined, async (error: unknown) => {
    const config: Config | undefined = isAxiosError(error) ? error.config : undefined
    if (!config || statusOf(error) !== 401 || config.renewed) throw error
    const hasLeft = () => session.guest !== config.guest
    if (hasLeft()) throw error
    // Calls that run together all get a 401. The first one renews for the others.
    const current = `Bearer ${await session.token()}`
    const isOld = config.headers.get('Authorization') === current
    config.headers.set('Authorization', isOld ? `Bearer ${await session.renew()}` : current)
    if (hasLeft()) throw error
    config.renewed = true
    return api.request(config)
  })

  return api
}
