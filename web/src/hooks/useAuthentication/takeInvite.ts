import { apiUrl } from '@/lib/axiosInstance'
import { useAuth } from '@/store/authSlice'

/**
 * Takes the code of `?invite=<code>` out of the address, so that it is not in the history or in a
 * copied address. Call it once, before the router reads the address.
 */
export function takeInvite() {
  const url = new URL(window.location.href)
  const code = url.searchParams.get('invite')
  if (code === null || !apiUrl()) return
  url.searchParams.delete('invite')
  window.history.replaceState(window.history.state, '', url)
  if (code) useAuth.getState().setInvite(code)
}
