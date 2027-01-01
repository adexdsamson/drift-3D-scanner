import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'block min-h-20 w-full resize-y rounded-sm border border-input bg-card px-2.5 py-2 text-[15px] leading-[22px] text-card-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring aria-invalid:border-destructive pointer-coarse:text-base',
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
