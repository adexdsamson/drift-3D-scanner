import { useRef, useState } from 'react'
import type { MouseEvent, RefObject } from 'react'
import { Popover } from 'radix-ui'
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

/** From the middle of a pin to just past its edge, in pixels. */
const PIN_REACH = 16

/** The pins that were under the pointer, for people to choose from. */
type Choice = { ids: string[]; at: RefObject<{ getBoundingClientRect: () => DOMRect }> }

const nameOf = ({ number, status, text }: Comment) => `Comment ${number}, ${status}: ${text}`

/** The comments on the scan. Goes inside ScanView. */
export function Pins({ comments, selectedId, draft, onSelect }: PinsProps) {
  const buttons = useRef(new Map<string, HTMLButtonElement>())
  const pressed = useRef<HTMLButtonElement>(null)
  const [choice, setChoice] = useState<Choice | null>(null)
  const choices = comments.filter(({ id }) => choice?.ids.includes(id))

  function onClick(event: MouseEvent<HTMLButtonElement>, comment: Comment) {
    const { clientX: x, clientY: y } = event
    const under = comments.filter(({ id }) => {
      const button = buttons.current.get(id)!
      const { left, top, width, height } = button.getBoundingClientRect()
      const away = Math.hypot(left + width / 2 - x, top + height / 2 - y)
      return away <= PIN_REACH && getComputedStyle(button).visibility !== 'hidden'
    })
    // The keyboard goes to each pin by itself.
    if (event.detail === 0 || under.length < 2) {
      // The edge of a button can lie over the pin of another.
      return onSelect(event.detail > 0 && under.length ? under[0] : comment)
    }
    pressed.current = event.currentTarget
    const at = new DOMRect(x, y)
    setChoice({ ids: under.map(({ id }) => id), at: { current: { getBoundingClientRect: () => at } } })
  }

  return (
    <>
      {comments.map((comment) => (
        <ScanMark key={comment.id} point={comment.point}>
          <button
            ref={(button) => {
              buttons.current.set(comment.id, button!)
              return () => void buttons.current.delete(comment.id)
            }}
            type="button"
            aria-label={nameOf(comment)}
            aria-pressed={comment.id === selectedId}
            onClick={(event) => onClick(event, comment)}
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
      {choice && choices.length > 0 && (
        <Popover.Root open onOpenChange={() => setChoice(null)}>
          <Popover.Anchor virtualRef={choice.at} />
          <Popover.Portal>
            {/* Takes the press that closes the list, or the scan would start a comment there. */}
            <div
              data-slot="pin-list-cover"
              className="fixed inset-0 z-20 touch-none"
              onWheel={() => setChoice(null)}
            />
          </Popover.Portal>
          <Popover.Portal>
            <Popover.Content
              aria-label="Comments at this spot"
              sideOffset={20}
              collisionPadding={12}
              onCloseAutoFocus={() => {
                // Not when a click somewhere else closed it.
                if (document.activeElement === document.body) pressed.current?.focus()
              }}
              className="z-20 grid max-h-64 w-64 overflow-auto rounded-md bg-popover p-1 text-popover-foreground shadow-(--shadow-float) outline-none"
            >
              {choices.map((comment) => (
                <button
                  key={comment.id}
                  type="button"
                  aria-label={nameOf(comment)}
                  onClick={() => {
                    setChoice(null)
                    onSelect(comment)
                  }}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-sm px-2 text-left text-sm outline-none hover:bg-secondary focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <Pin status={comment.status} number={comment.number} />
                  <span className="truncate">{comment.text}</span>
                </button>
              ))}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </>
  )
}
