import { createRoomApi, statusOf } from '@/lib/axiosInstance'
import {
  checkText,
  CommentError,
  type Comment,
  type CommentStore,
  type Reply,
} from '@/types/comment'
import type { Session } from '@/types/session'

/** Gives a refusal the words to show. Any other error stays as it is. */
async function explain<T>(
  request: Promise<{ data: T }>,
  reasons: Record<number, CommentError['reason']>,
): Promise<T> {
  try {
    return (await request).data
  } catch (error) {
    const reason = { 403: 'refused', 429: 'busy', ...reasons }[statusOf(error) ?? 0]
    throw reason ? new CommentError(reason as CommentError['reason']) : error
  }
}

/** The comments of the room that the session is for. */
export function createApiStore(session: Session): CommentStore {
  const api = createRoomApi(session)
  const url = (id: string) => `/api/comments/${encodeURIComponent(id)}`

  return {
    async list() {
      try {
        return (await api.get<Comment[]>('/api/comments')).data
      } catch (error) {
        // The room has closed. Renewing is refused too then, and the session ends itself.
        if (statusOf(error) === 404) await session.renew()
        throw error
      }
    },
    // A 404 here is the room, not a comment. The list that is fetched next finds that out.
    add: async ({ point, camera, text, requestId }) =>
      explain(
        api.post<Comment>('/api/comments', { point, camera, text: checkText(text), requestId }),
        { 409: 'full' },
      ),
    update: async (id, { text, status }) =>
      explain(
        api.patch<Comment>(url(id), {
          text: text === undefined ? undefined : checkText(text),
          status,
        }),
        { 404: 'gone' },
      ),
    remove: (id) => explain(api.delete(url(id)), { 404: 'gone' }),
    reply: async (id, text, requestId) =>
      explain(api.post<Reply>(`${url(id)}/replies`, { text: checkText(text), requestId }), {
        404: 'gone',
        409: 'fullReplies',
      }),
  }
}
