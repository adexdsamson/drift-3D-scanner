import { createContext, useContext } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { usePolling } from '@/services/polling'
import { noticeIfAsleep } from '@/services/server'
import type { CommentPatch, CommentStore, NewComment } from '@/types/comment'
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

/** Gets the list again after success and after failure, when the list may be out of date. */
function useChange<Input, Output>(change: (store: CommentStore, input: Input) => Promise<Output>) {
  const store = useContext(CommentStoreContext)
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: Input) => change(store, input),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['history'] })
      return client.invalidateQueries({ queryKey: KEY })
    },
    networkMode,
  })
}

export const useAddComment = () => useChange((store, input: NewComment) => store.add(input))

export const useUpdateComment = () =>
  useChange((store, { id, ...patch }: { id: string } & CommentPatch) => store.update(id, patch))

export const useRemoveComment = () => useChange((store, id: string) => store.remove(id))

export const useReply = () =>
  useChange((store, { id, text }: { id: string; text: string }) => store.reply(id, text))
