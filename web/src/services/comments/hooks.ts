import { createContext, useContext } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { usePolling } from '@/services/polling'
import { noticeIfAsleep } from '@/services/server'
import type { Comment, CommentPatch, CommentStore, NewComment, RequestId } from '@/types/comment'
import { createLocalStore } from './localStore'

/** The active store. Comments stay in this browser unless a provider says otherwise. */
export const CommentStoreContext = createContext<CommentStore>(createLocalStore())

const KEY = ['comments']

// Without this, React Query holds calls back while offline, and a post would wait for ever.
const networkMode = 'always'

export function useComments() {
  const store = useContext(CommentStoreContext)
  const client = useQueryClient()
  const { room, options } = usePolling()
  return useQuery({
    queryKey: [...KEY, room],
    queryFn: () => store.list().catch((error) => noticeIfAsleep(client, error)),
    networkMode,
    ...options,
  })
}

/**
 * Shows a change at once in the list, with `apply`, and then gets the list again. After a failure it
 * waits for the new list, which can say why.
 */
function useChange<Input, Output>(
  change: (store: CommentStore, input: Input) => Promise<Output>,
  apply: (comments: Comment[], output: Output, input: Input) => Comment[],
) {
  const store = useContext(CommentStoreContext)
  const client = useQueryClient()
  const { room } = usePolling()
  return useMutation({
    mutationFn: async (input: Input) => {
      const output = await change(store, input)
      // The room from when it started: by now another one can be open.
      client.setQueryData<Comment[]>([...KEY, room], (old) => old && apply(old, output, input))
      return output
    },
    onSettled: (_, error) => {
      void client.invalidateQueries({ queryKey: ['history'] })
      const listed = client.invalidateQueries({ queryKey: KEY })
      return error ? listed : undefined
    },
    networkMode,
  })
}

/** Puts `item` in the place of the one with its id, or at the end. */
const put = <Item extends { id: string }>(items: Item[], item: Item) =>
  items.some(({ id }) => id === item.id)
    ? items.map((old) => (old.id === item.id ? item : old))
    : [...items, item]

export const useAddComment = () =>
  useChange((store, input: NewComment & { requestId: RequestId }) => store.add(input), put)

export const useUpdateComment = () =>
  useChange(
    (store, { id, ...patch }: { id: string } & CommentPatch) => store.update(id, patch),
    (comments, changed) => comments.map((old) => (old.id === changed.id ? changed : old)),
  )

export const useRemoveComment = () => 
  useChange(
    (store, id: string) => store.remove(id),
    (comments, _, id) => comments.filter((old) => old.id !== id),
  )

export const useReply = () =>
  useChange(
    (store, { id, text, requestId }: { id: string; text: string; requestId: RequestId }) =>
      store.reply(id, text, requestId),
    (comments, reply, { id }) =>
      comments.map((old) => (old.id === id ? { ...old, replies: put(old.replies, reply) } : old)),
  )
