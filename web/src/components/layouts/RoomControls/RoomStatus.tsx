import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useAuthentication } from '@/hooks/useAuthentication'
import { useAuth } from '@/store/authSlice'
import { CommentError } from '@/types/comment'

/** A server that is awake answers sooner than this. */
const SHOW_AFTER = 600

const BUSY = new CommentError('busy').message

const BOX = 'material flex max-w-[min(24rem,100%)] items-center gap-3 px-4 py-2 text-sm'

/** What is wrong with the server or the room. The scan stays usable. */
export function RoomStatus() {
  const { server, openError, openAgain } = useAuthentication()
  const notice = useAuth((state) => state.notice)
  const setNotice = useAuth((state) => state.setNotice)

  return (
    <>
      <div role="status" className="empty:hidden">
        {server.state === 'waking' && <Waking />}
        {server.state === 'busy' && <div className={BOX}>{BUSY}</div>}
        {server.state === 'offline' && (
          <div className={BOX}>
            Can’t reach the server. You can still look around.
            <Button variant="ghost" size="sm" onClick={server.retry}>
              Try again
            </Button>
          </div>
        )}
      </div>
      <div role="alert" className="grid gap-2 empty:hidden">
        {notice && (
          <div className={BOX}>
            {notice}
            <Button variant="ghost" size="sm" onClick={() => setNotice(null)}>
              Close
            </Button>
          </div>
        )}
        {openError && server.state === 'awake' && (
          <div className={BOX}>
            {openError}
            <Button variant="ghost" size="sm" onClick={openAgain}>
              Try again
            </Button>
          </div>
        )}
      </div>
    </>
  )
}

function Waking() {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SHOW_AFTER)
    return () => clearTimeout(timer)
  }, [])
  if (!shown) return null
  return (
    <div className={BOX}>
      <span
        aria-hidden
        className="size-4 shrink-0 animate-spin rounded-full border-2 border-input border-t-transparent motion-reduce:animate-none"
      />
      Waking the server, about a minute.
    </div>
  )
}
