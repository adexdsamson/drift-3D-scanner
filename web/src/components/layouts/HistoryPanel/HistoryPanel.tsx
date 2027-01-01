import { Button } from '@/components/ui/button'
import { when } from '@/lib/when'
import { useHistory } from '@/services/rooms'
import type { HistoryEntry } from '@/types/session'

const DID: Record<HistoryEntry['action'], string> = {
  added: 'added',
  replied: 'replied to',
  edited: 'edited',
  resolved: 'resolved',
  reopened: 'reopened',
  deleted: 'deleted',
}

/** Who did what in the room, newest first. It asks the API only while it is on the page. */
export function HistoryPanel() {
  const history = useHistory()

  if (!history.data) {
    if (!history.isError) return null
    return (
      <div className="grid justify-items-center gap-2 px-4 py-8 text-center">
        <p role="alert" className="text-sm">
          Couldn’t load the history.
        </p>
        <Button size="sm" onClick={() => history.refetch()}>
          Try again
        </Button>
      </div>
    )
  }
  if (!history.data.length) {
    return (
      <div className="grid justify-items-center gap-2 px-4 py-8 text-center">
        <h3 className="text-xl leading-[26px] font-semibold tracking-[-0.015em]">No history yet</h3>
        <p className="max-w-[32ch] text-sm text-muted-foreground">
          Changes to comments will show here.
        </p>
      </div>
    )
  }
  return (
    <ul>
      {history.data.map(({ id, guestName, action, commentNumber, at }) => (
        <li
          key={id}
          className="flex justify-between gap-3 px-2 py-3 text-sm not-first:shadow-[0_-1px_0_var(--border)]"
        >
          <span>
            <b className="font-semibold">{guestName}</b> {DID[action] ?? action} comment{' '}
            {commentNumber}
          </span>
          <time
            dateTime={at}
            title={new Date(at).toLocaleString()}
            className="shrink-0 text-[13px] text-muted-foreground"
          >
            {when(at)}
          </time>
        </li>
      ))}
    </ul>
  )
}
