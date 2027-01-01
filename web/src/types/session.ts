export type Role = 'Viewer' | 'Reviewer' | 'Lead'

/** From the lowest to the highest. */
export const ROLES: Role[] = ['Viewer', 'Reviewer', 'Lead']

/** How the API calls get their token. */
export type Session = {
  token(): Promise<string>
  /** Asks for a new token. Rejects if the room has closed. */
  renew(): Promise<string>
  /** The role in effect, which "View as" can lower. */
  role: Role
}

export type HistoryEntry = {
  id: string
  guestName: string
  action: 'added' | 'replied' | 'edited' | 'resolved' | 'reopened' | 'deleted'
  /** The comment can be deleted by now. */
  commentId: string | null
  commentNumber: number | null
  at: string
}
