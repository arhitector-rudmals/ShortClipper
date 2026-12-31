import * as React from "react"
import { MinusIcon, PlusIcon } from "lucide-react"
import { cn } from "@/lib/utils"

export interface NumberInputProps {
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  /** Increment for the −/+ buttons. */
  step?: number
  /** Accessible name — also used as the input's aria-label. */
  label: string
  className?: string
  inputClassName?: string
  disabled?: boolean
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/** Snaps to the step grid so repeated taps never drift into float noise. */
function snap(value: number, step: number): number {
  if (step <= 0) return value
  const rounded = Math.round(value / step) * step
  return Number(rounded.toFixed(4))
}

/**
 * Numeric field you can type into, with −/+ steppers on both edges —
 * the shared replacement for every plain `type="number"` input.
 */
function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 1,
  label,
  className,
  inputClassName,
  disabled = false,
}: NumberInputProps) {
  const [text, setText] = React.useState(String(value))
  const [editing, setEditing] = React.useState(false)

  // Follow external changes (preset chips, presets, persistence) — but never
  // clobber the digits the user is in the middle of typing.
  React.useEffect(() => {
    if (!editing) setText(String(value))
  }, [value, editing])

  function commit(raw: string) {
    setText(raw)
    if (raw.trim() === "") return
    const parsed = Number(raw.replace(",", "."))
    if (!Number.isFinite(parsed)) return
    onChange(clamp(parsed, min, max))
  }

  function nudge(direction: 1 | -1) {
    const next = clamp(snap(value + direction * step, step), min, max)
    // Snap can land back on the same value (e.g. at a fractional step) —
    // always move by at least one step so the button never feels dead.
    const safe = next === value ? clamp(value + direction * step, min, max) : next
    setText(String(safe))
    onChange(safe)
  }

  const canDecrement = !disabled && snap(value - step, step) >= min - 1e-9
  const canIncrement = !disabled && snap(value + step, step) <= max + 1e-9

  return (
    <div
      data-slot="number-input"
      className={cn(
        "flex h-8 items-center overflow-hidden rounded-md border border-input bg-transparent shadow-xs transition-[color,box-shadow] dark:bg-input/30",
        disabled && "pointer-events-none opacity-50",
        className,
      )}
    >
      <button
        type="button"
        aria-label={`Уменьшить: ${label}`}
        disabled={!canDecrement}
        onClick={() => nudge(-1)}
        className="flex h-full w-6 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
      >
        <MinusIcon className="size-3" />
      </button>
      <input
        type="number"
        inputMode="decimal"
        aria-label={label}
        title={label}
        min={min}
        max={max}
        step={step}
        value={text}
        disabled={disabled}
        onChange={(event) => commit(event.target.value)}
        onFocus={() => setEditing(true)}
        onBlur={() => {
          setEditing(false)
          setText(String(value))
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur()
        }}
        className={cn(
          "h-full w-full min-w-0 border-0 bg-transparent px-1 text-center text-xs tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
          inputClassName,
        )}
      />
      <button
        type="button"
        aria-label={`Увеличить: ${label}`}
        disabled={!canIncrement}
        onClick={() => nudge(1)}
        className="flex h-full w-6 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-30"
      >
        <PlusIcon className="size-3" />
      </button>
    </div>
  )
}

export { NumberInput }
