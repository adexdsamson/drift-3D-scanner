import { Pin } from '@/components/ui/pin'
import type { Comment } from '@/types/comment'
import type { Vec3 } from '@/types/scan'
import { ScanMark } from './ScanMark'

type PinsProps = {
  comments: Comment[]
  selectedId?: string
  /** Where the comment that is being written will go. */
  draft?: Vec3
  onSelect: (comment: Comment) => void
}

/** The comments on the scan. Goes inside ScanView. */
export function Pins({ comments, selectedId, draft, onSelect }: PinsProps) {
  return (
    <>
      {comments.map((comment) => (
        <ScanMark key={comment.id} point={comment.point}>
          <button
            type="button"
            aria-label={`Comment ${comment.number}, ${comment.status}: ${comment.text}`}
            aria-pressed={comment.id === selectedId}
            onClick={() => onSelect(comment)}
            className="pointer-events-auto grid size-11 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
          >
            <Pin
              status={comment.status}
              number={comment.number}
              selected={comment.id === selectedId}
            />
          </button>
        </ScanMark>
      ))}
      {draft && (
        <ScanMark point={draft}>
          <Pin status="draft" />
        </ScanMark>
      )}
    </>
  )
}
