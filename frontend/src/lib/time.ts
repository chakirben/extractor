export interface TimeParts {
  minutes: number
  seconds: number
  millis: number
}

export function splitTime(t: number): TimeParts {
  const totalMs = Math.max(0, Math.round((Number.isFinite(t) ? t : 0) * 1000))
  return {
    minutes: Math.floor(totalMs / 60000),
    seconds: Math.floor((totalMs % 60000) / 1000),
    millis: totalMs % 1000,
  }
}

export const joinTime = (p: TimeParts) => p.minutes * 60 + p.seconds + p.millis / 1000

const pad = (n: number, w: number) => String(n).padStart(w, '0')

/** 72.35 -> "01:12.350" */
export function formatTime(t: number): string {
  const { minutes, seconds, millis } = splitTime(t)
  return `${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(millis, 3)}`
}

/** 72.35 -> "1:12" (compact, for the player clock) */
export function formatClock(t: number): string {
  const { minutes, seconds } = splitTime(Math.floor(t))
  const h = Math.floor(minutes / 60)
  return h > 0 ? `${h}:${pad(minutes % 60, 2)}:${pad(seconds, 2)}` : `${minutes}:${pad(seconds, 2)}`
}

/** File-name friendly: 12.35 -> "00-12-350" */
export function fileTime(t: number): string {
  const { minutes, seconds, millis } = splitTime(t)
  return `${pad(minutes, 2)}-${pad(seconds, 2)}-${pad(millis, 3)}`
}

/** Parse "mm:ss.mmm", "mm:ss", "ss.mmm" or plain seconds. Returns null when invalid. */
export function parseTime(text: string): number | null {
  const s = text.trim()
  if (!s) return null
  const parts = s.split(':')
  if (parts.length > 3 || parts.some((p) => p === '' || !/^\d+(\.\d+)?$/.test(p))) return null
  return parts.reduce((acc, p) => acc * 60 + parseFloat(p), 0)
}
