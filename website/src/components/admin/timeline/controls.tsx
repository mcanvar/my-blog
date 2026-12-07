'use client'

import { useId, type ReactNode } from 'react'

const group = 'inline-flex rounded-lg border border-line bg-white'
const segment =
  'relative cursor-pointer first:rounded-l-[7px] last:rounded-r-[7px] not-first:border-l not-first:border-line'
const face =
  'block rounded-[inherit] px-2.5 py-1 text-sm whitespace-nowrap select-none peer-checked:bg-nature-dark peer-checked:text-white peer-disabled:cursor-not-allowed peer-focus-visible:relative peer-focus-visible:z-10 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-(--focus)'

interface ChoiceProps<T extends string> {
  label: string
  name: string
  options: readonly T[]
  value: T
  onChange: (value: T) => void
  /** The visible text of an option, when it is not the value itself. */
  render?: (value: T) => ReactNode
  disabled?: boolean
}

/** One of a few, as a row of segments: native radios, so arrow keys move between them. */
export function Choice<T extends string>({
  label,
  name,
  options,
  value,
  onChange,
  render,
  disabled,
}: ChoiceProps<T>) {
  const id = useId()
  return (
    <div className="flex items-center gap-2" role="radiogroup" aria-labelledby={id}>
      <span id={id} className="text-xs text-fern">
        {label}
      </span>
      <span className={group}>
        {options.map((item) => (
          <label key={item} className={segment}>
            <input
              type="radio"
              name={name}
              value={item}
              checked={value === item}
              disabled={disabled}
              onChange={() => onChange(item)}
              className="peer absolute inset-0 z-10 cursor-pointer opacity-0 disabled:cursor-not-allowed"
            />
            <span className={face}>{render ? render(item) : item}</span>
          </label>
        ))}
      </span>
    </div>
  )
}

interface TogglesProps<T extends string> {
  label: string
  options: readonly T[]
  value: readonly T[]
  onChange: (value: T[]) => void
  render?: (value: T) => ReactNode
  /** At least this many stay on: the last ones cannot be switched off. */
  min?: number
  disabled?: boolean
}

/** Any of a few, as a row of segments: native checkboxes. */
export function Toggles<T extends string>({
  label,
  options,
  value,
  onChange,
  render,
  min = 0,
  disabled,
}: TogglesProps<T>) {
  const id = useId()
  return (
    <div className="flex items-center gap-2" role="group" aria-labelledby={id}>
      <span id={id} className="text-xs text-fern">
        {label}
      </span>
      <span className={group}>
        {options.map((item) => {
          const checked = value.includes(item)
          return (
            <label key={item} className={segment}>
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled || (checked && value.length <= min)}
                onChange={() =>
                  onChange(
                    checked
                      ? value.filter((v) => v !== item)
                      : options.filter((o) => o === item || value.includes(o))
                  )
                }
                className="peer absolute inset-0 z-10 cursor-pointer opacity-0 disabled:cursor-not-allowed"
              />
              <span className={face}>{render ? render(item) : item}</span>
            </label>
          )
        })}
      </span>
    </div>
  )
}
