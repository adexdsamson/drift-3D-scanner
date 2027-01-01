/** The key to the height colours. `min` and `max` are in metres. Points past them have the end colours. */
export function HeightLegend({ min, max }: { min: number; max: number }) {
  const metres = (value: number) => `${value.toFixed(1)} m`
  return (
    <div
      role="img"
      aria-label={`Colour shows height, from ${min.toFixed(1)} metres or less to ${max.toFixed(1)} metres or more`}
      className="flex h-28 gap-2 text-xs tabular-nums"
    >
      <div className="w-2 rounded-full bg-[linear-gradient(to_top,var(--ramp-1),var(--ramp-2),var(--ramp-3),var(--ramp-4))]" />
      <div className="flex flex-col justify-between text-muted-foreground">
        <span>≥ {metres(max)}</span>
        <span>{metres((min + max) / 2)}</span>
        <span>≤ {metres(min)}</span>
      </div>
    </div>
  )
}
