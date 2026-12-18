import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { joinTime, splitTime } from '../lib/time'

interface Props {
  time: number
  duration: number
  onSubmit: (t: number) => void
}

type Field = 'minutes' | 'seconds' | 'millis'
const WIDTH: Record<Field, number> = { minutes: 2, seconds: 2, millis: 3 }

/** mm : ss : mmm editor. Shows the live position until the user edits a field; Enter seeks. */
export function TimestampInput({ time, duration, onSubmit }: Props) {
  const [draft, setDraft] = useState<Record<Field, string> | null>(null)
  const refs = { minutes: useRef<HTMLInputElement>(null), seconds: useRef<HTMLInputElement>(null), millis: useRef<HTMLInputElement>(null) }
  const live = splitTime(time)
  const shown: Record<Field, string> = draft ?? {
    minutes: String(live.minutes).padStart(2, '0'),
    seconds: String(live.seconds).padStart(2, '0'),
    millis: String(live.millis).padStart(3, '0'),
  }

  // Leaving the whole control without pressing Enter discards the edit.
  const group = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = group.current
    if (!el) return
    const onOut = (e: FocusEvent) => {
      if (!el.contains(e.relatedTarget as Node)) setDraft(null)
    }
    el.addEventListener('focusout', onOut)
    return () => el.removeEventListener('focusout', onOut)
  }, [])

  const submit = () => {
    const values = draft ?? shown
    const n = (s: string) => (s.trim() === '' ? 0 : parseInt(s, 10) || 0)
    let t = joinTime({ minutes: n(values.minutes), seconds: n(values.seconds), millis: n(values.millis) })
    if (duration > 0) t = Math.min(t, duration)
    setDraft(null)
    onSubmit(Math.max(0, t))
  }

  const onKey = (field: Field) => (e: KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation() // keep player shortcuts out of the fields
    if (e.key === 'Enter') {
      e.preventDefault()
      submit()
      ;(e.target as HTMLInputElement).blur() // hand the keyboard back to player shortcuts (E, ←/→)
    } else if (e.key === 'Escape') {
      setDraft(null)
      ;(e.target as HTMLInputElement).blur()
    } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault()
      const cur = parseInt(shown[field], 10) || 0
      const next = Math.max(0, cur + (e.key === 'ArrowUp' ? 1 : -1))
      setDraft({ ...shown, [field]: String(next).padStart(WIDTH[field], '0') })
    }
  }

  const field = (name: Field, label: string, max: number) => (
    <input
      ref={refs[name]}
      aria-label={label}
      title={label}
      inputMode="numeric"
      maxLength={name === 'minutes' ? 4 : WIDTH[name]}
      className="w-[3.2ch] min-w-0 bg-transparent text-center font-mono text-[15px] tabular-nums text-neutral-900 outline-none selection:bg-blue-200"
      style={{ width: `${(name === 'minutes' ? Math.max(2, shown.minutes.length) : WIDTH[name]) + 0.6}ch` }}
      value={shown[name]}
      onFocus={(e) => e.target.select()}
      onKeyDown={onKey(name)}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '')
        if (name !== 'minutes' && digits !== '' && parseInt(digits, 10) > max) return
        setDraft({ ...shown, [name]: digits })
        if (name !== 'millis' && digits.length >= WIDTH[name] && name !== 'minutes') {
          refs[name === 'seconds' ? 'millis' : 'seconds'].current?.focus()
        }
      }}
    />
  )

  return (
    <div
      ref={group}
      className={`flex h-9 items-center rounded-lg border bg-white px-2 transition-colors focus-within:border-neutral-400 focus-within:ring-2 focus-within:ring-blue-500/20 ${
        draft ? 'border-blue-400' : 'border-neutral-200'
      }`}
    >
      {field('minutes', 'Minutes', 9999)}
      <span className="px-0.5 font-mono text-neutral-400">:</span>
      {field('seconds', 'Seconds', 59)}
      <span className="px-0.5 font-mono text-neutral-400">:</span>
      {field('millis', 'Milliseconds', 999)}
    </div>
  )
}
