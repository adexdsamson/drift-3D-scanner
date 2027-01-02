import { useId, useLayoutEffect, useRef } from 'react'
import type { ComponentProps, KeyboardEvent } from 'react'
import { Forge, Forger, useForge } from '@adexdsamson/forge'
import { useFormState, useWatch, type Control } from 'react-hook-form'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useToaster } from '@/hooks/useToaster'
import { newId } from '@/lib/id'
import { checkText, CommentError, MAX_TEXT, type RequestId } from '@/types/comment'

type Values = { text: string }

type FieldsProps = {
  label: string
  placeholder?: string
  submitLabel: string
  /** On the button while it waits. */
  busyLabel?: string
  /** The box takes focus at the start and each time this changes. */
  focusKey?: unknown
  /** Why it can't be posted any more. The text can still be read and copied. */
  closedReason?: string
  onCancel: () => void
}

type CommentFormProps = FieldsProps & {
  initialText?: string
  /** Shown when the post fails for a reason the store does not give. */
  failedMessage?: string
  /** Shown when the post fails after Cancel, when the form is not there to say so. */
  cancelledMessage?: string
  /**
   * Gets trimmed text. The box is cleared only if this resolves. `requestId` is the same when the same
   * text for the same `focusKey` is sent again.
   */
  onSubmit: (text: string, requestId: RequestId) => Promise<unknown>
}

const RULES = {
  required: new CommentError('empty').message,
  // Spaces at the ends are not kept, so they don't count.
  validate: (text: string) => {
    try {
      return Boolean(checkText(text))
    } catch (error) {
      return (error as CommentError).message
    }
  },
}

export function CommentForm({
  initialText = '',
  failedMessage = 'Couldn’t post. Your text is still here. Try again.',
  cancelledMessage = 'Couldn’t post the comment that you cancelled.',
  onSubmit,
  onCancel,
  ...fields
}: CommentFormProps) {
  const toast = useToaster()
  const cancelled = useRef(false)
  const sent = useRef<{ text: string; focusKey: unknown; requestId: RequestId } | null>(null)
  const { control, reset, setError } = useForge<Values>({
    defaultValues: { text: initialText },
  })

  /** The server can have made the comment, and only its answer got lost. */
  function requestIdFor(text: string) {
    const { focusKey } = fields
    if (sent.current?.text !== text || sent.current.focusKey !== focusKey)
      sent.current = { text, focusKey, requestId: newId() }
    return sent.current.requestId
  }

  async function submit({ text }: Values) {
    cancelled.current = false
    try {
      const checked = checkText(text)
      await onSubmit(checked, requestIdFor(checked))
    } catch (error) {
      if (cancelled.current) return toast(cancelledMessage)
      const message = error instanceof CommentError ? error.message : failedMessage
      setError('text', { message }, { shouldFocus: true })
      return
    }
    sent.current = null
    reset()
  }

  // Forge gives each child a `control` prop, which is not valid on a plain element, so it
  // gets one component instead.
  return (
    <Forge control={control} onSubmit={submit} noValidate>
      <Fields
        {...fields}
        onCancel={() => {
          cancelled.current = true
          onCancel()
        }}
        control={control}
      />
    </Forge>
  )
}

function Fields({
  label,
  placeholder,
  submitLabel,
  busyLabel = 'Posting…',
  focusKey,
  closedReason,
  onCancel,
  control,
}: FieldsProps & { control: Control<Values> }) {
  const id = useId()
  const fields = useRef<HTMLDivElement>(null)
  const text = useWatch({ control, name: 'text' })
  const { errors, isSubmitting } = useFormState({ control })
  const blocked = isSubmitting || closedReason !== undefined

  // Not the form's setFocus: it waits for a timer, and the first keys someone types are lost.
  useLayoutEffect(() => fields.current?.querySelector('textarea')?.focus(), [focusKey])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') onCancel()
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      if (!blocked) event.currentTarget.closest('form')?.requestSubmit()
    }
  }

  return (
    <div ref={fields} onKeyDown={onKeyDown}>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">
        {label}
      </label>
      <Forger<Values>
        name="text"
        component={CommentBox}
        rules={RULES}
        id={id}
        placeholder={placeholder}
        readOnly={blocked}
        aria-describedby={`${id}-error`}
      />
      <p id={`${id}-error`} role="alert" className="mt-1 text-[13px] text-destructive">
        {closedReason ?? errors.text?.message}
      </p>
      <div className="mt-2 flex items-center justify-end gap-2">
        <span className="mr-auto text-[13px] text-muted-foreground tabular-nums">
          {text.trim().length} / {MAX_TEXT}
        </span>
        <Button variant="ghost" size="sm" type="button" onClick={onCancel}>
          Cancel
        </Button>
        <Button size="sm" type="submit" disabled={blocked}>
          {isSubmitting ? busyLabel : submitLabel}
        </Button>
      </div>
    </div>
  )
}

/** Forger also passes the error and its `control`, which a textarea has no use for. */
function CommentBox({
  error,
  control,
  ...props
}: ComponentProps<'textarea'> & { error?: string; control?: unknown }) {
  void control
  return <Textarea aria-invalid={Boolean(error)} {...props} />
}
