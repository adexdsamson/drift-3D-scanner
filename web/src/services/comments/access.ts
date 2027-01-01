import { isShared, useAuth } from '@/store/authSlice'
import type { Comment } from '@/types/comment'
import type { Role } from '@/types/session'

/**
 * What to show to a role. The API decides for itself, with the same table in
 * api/Comments/Permissions.cs.
 */
export function accessOf(role: Role, guestId: string) {
  const writes = role !== 'Viewer'
  const isOwn = (comment: Comment) => writes && comment.authorId === guestId
  return {
    /** Comments and replies. */
    add: writes,
    edit: isOwn,
    resolve: (comment: Comment) => role === 'Lead' || isOwn(comment),
    remove: role === 'Lead',
  }
}

/** What this person may do now. In this browser only, everything is theirs. */
export function useAccess() {
  const session = useAuth((state) => state.session)
  const shared = useAuth(isShared)
  if (!shared) return accessOf('Lead', 'me')
  // Nothing until the room has opened.
  return accessOf(session?.role ?? 'Viewer', session?.guestId ?? '')
}
