import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

type SliderProps = Omit<ComponentProps<'input'>, 'type' | 'value' | 'onChange'> & {
  label: string
  value: number
  onValueChange: (value: number) => void
  format?: (value: number) => string
}

/** A native range input with its label and current value. */
function Slider({ label, value, onValueChange, format = String, className, ...props }: SliderProps) {
  return (
    <label data-slot="slider" className={cn('grid gap-1', className)}>
      <span className="flex justify-between gap-3 text-[13px] text-muted-foreground tabular-nums">
        {label}
        <b>{format(value)}</b>
      </span>
      <input
        type="range"
        value={value}
        aria-valuetext={format(value)}
        onChange={(event) => onValueChange(event.target.valueAsNumber)}
        className="m-0 h-6 w-full accent-primary outline-none focus-visible:ring-[3px] focus-visible:ring-ring pointer-coarse:h-11"
        {...props}
      />
    </label>
  )
}

export { Slider }
