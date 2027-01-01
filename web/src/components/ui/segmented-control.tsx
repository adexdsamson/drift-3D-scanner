import { RadioGroup, Tabs } from 'radix-ui'

const LIST = 'inline-flex gap-0.5 rounded-full bg-secondary p-0.5'
const ITEM =
  'h-7 cursor-pointer rounded-full px-3 text-sm font-medium text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring disabled:cursor-default disabled:opacity-40 pointer-coarse:min-h-10'
const ON =
  'bg-card text-foreground shadow-[0_1px_3px_rgba(0,0,0,.18),inset_0_0_0_1px_var(--border)]'

type Props<Value extends string> = {
  label: string
  value: Value
  onValueChange: (value: Value) => void
  options: { value: Value; label: string; disabled?: boolean }[]
}

/** One choice from two to four. Arrow keys move the choice. */
function SegmentedControl<Value extends string>({
  label,
  value,
  onValueChange,
  options,
}: Props<Value>) {
  return (
    <RadioGroup.Root
      aria-label={label}
      orientation="horizontal"
      value={value}
      onValueChange={(next) => onValueChange(next as Value)}
      className={LIST}
    >
      {options.map((option) => (
        <RadioGroup.Item
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          className={`${ITEM} ${option.value === value ? ON : ''}`}
        >
          {option.label}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  )
}

/** The same, for the tabs of a panel. Goes inside Tabs.Root. */
function SegmentedTabs({ label, options }: { label: string; options: Props<string>['options'] }) {
  return (
    <Tabs.List aria-label={label} className={LIST}>
      {options.map((option) => (
        <Tabs.Trigger
          key={option.value}
          value={option.value}
          className={`${ITEM} data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-[0_1px_3px_rgba(0,0,0,.18),inset_0_0_0_1px_var(--border)]`}
        >
          {option.label}
        </Tabs.Trigger>
      ))}
    </Tabs.List>
  )
}

export { SegmentedControl, SegmentedTabs }
