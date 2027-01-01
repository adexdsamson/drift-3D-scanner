import { useState, type ReactNode } from 'react'
import { session } from '@/hooks/useAuthentication'
import { isShared, useAuth } from '@/store/authSlice'
import { createApiStore } from './apiStore'
import { CommentStoreContext } from './hooks'
import { createLocalStore } from './localStore'

/** The comments of the room, or of this browser when there is no room. */
export function CommentsProvider({ children }: { children: ReactNode }) {
  const shared = useAuth(isShared)
  const [stores] = useState(() => ({ room: createApiStore(session), browser: createLocalStore() }))
  return (
    <CommentStoreContext value={shared ? stores.room : stores.browser}>
      {children}
    </CommentStoreContext>
  )
}
