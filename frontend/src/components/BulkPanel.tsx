import { Layers, Loader2, Play, X } from 'lucide-react'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { BulkMode, BulkRequest, Job } from '../api/types'
import { formatTime, parseTime } from '../lib/time'

const FPS_PRESETS = [0.5, 1, 2, 5, 10]
const INTERVAL_PRESETS = [0.5, 1, 2, 5]

interface Props {
  duration: number
  fps: number
  currentTime: number
  job: Job | null
  onStart: (req: BulkRequest) => void
  onCancel: () => void
  onClose: () => void
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="grid rounded-lg bg-neutral-100 p-0.5" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={`h-7 rounded-md text-[13px] font-medium transition-colors ${
            value === v ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-500 hover:text-neutral-800'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="label">{label}</span>
        {hint && <span className="text-[11px] text-neutral-400">{hint}</span>}
      </div>
      {children}
    </div>
  )
}

export function BulkPanel({ duration, fps, currentTime, job, onStart, onCancel, onClose }: Props) {
  const [mode, setMode] = useState<BulkMode>('interval')
  const [fpsPreset, setFpsPreset] = useState<number | 'custom'>(1)
  const [fpsCustom, setFpsCustom] = useState('3')
  const [intPreset, setIntPreset] = useState<number | 'custom'>(1)
  const [intCustom, setIntCustom] = useState('0.25')
  const [sensitivity, setSensitivity] = useState(60)
  const [startText, setStartText] = useState(formatTime(0))
  const [endText, setEndText] = useState(formatTime(duration))
  const [maxFrames, setMaxFrames] = useState('300')
  const [format, setFormat] = useState<'jpg' | 'png'>('png')
  const [quality, setQuality] = useState(92)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => setEndText(formatTime(duration)), [duration])

  const running = job?.status === 'running'
  const start = parseTime(startText)
  const end = parseTime(endText)
  const rateValue =
    mode === 'fps'
      ? fpsPreset === 'custom' ? parseFloat(fpsCustom) : fpsPreset
      : mode === 'interval'
        ? intPreset === 'custom' ? parseFloat(intCustom) : intPreset
        : 1
  const span = start !== null && end !== null ? Math.max(0, Math.min(end, duration) - start) : 0
  const max = parseInt(maxFrames, 10)
  const estimate =
    mode === 'scene' || !(rateValue > 0)
      ? null
      : Math.min(
          Math.floor(span * (mode === 'fps' ? Math.min(rateValue, fps || rateValue) : 1 / rateValue)) + 1,
          Number.isFinite(max) && max > 0 ? max : Infinity,
        )

  const submit = () => {
    setErr(null)
    if (start === null || end === null) return setErr('Use mm:ss.mmm for start and end.')
    if (end <= start) return setErr('End must be after start.')
    if (!(rateValue > 0)) return setErr(mode === 'fps' ? 'Enter a valid FPS value.' : 'Enter a valid interval.')
    if (mode === 'fps' && rateValue > 120) return setErr('FPS must be 120 or lower.')
    if (mode === 'interval' && rateValue < 0.01) return setErr('Interval must be at least 0.01 s.')
    if (!(max >= 1 && max <= 10000)) return setErr('Max frames must be between 1 and 10000.')
    onStart({
      mode,
      value: rateValue,
      sensitivity,
      start,
      end: Math.min(end, duration),
      maxFrames: max,
      format,
      quality,
    })
  }

  const chip = (active: boolean) => `chip ${active ? 'chip-active' : ''}`

  return (
    <div className="card flex flex-col">
      <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Layers className="h-4 w-4 text-neutral-500" /> Bulk Extraction
        </div>
        <button className="icon-btn -mr-1.5" onClick={onClose} aria-label="Close bulk extraction">
          <X className="h-4 w-4" />
        </button>
      </div>

      <fieldset disabled={running} className="flex flex-col gap-4 px-4 py-4 disabled:opacity-60">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            ['fps', 'FPS'],
            ['interval', 'Interval'],
            ['scene', 'Scenes'],
          ]}
        />

        {mode === 'fps' && (
          <Field label="Frames per second" hint={fps ? `source ${+fps.toFixed(3)} fps` : undefined}>
            <div className="flex flex-wrap gap-1.5">
              {FPS_PRESETS.map((v) => (
                <button key={v} type="button" className={chip(fpsPreset === v)} onClick={() => setFpsPreset(v)}>
                  {v}
                </button>
              ))}
              <button type="button" className={chip(fpsPreset === 'custom')} onClick={() => setFpsPreset('custom')}>
                Custom
              </button>
            </div>
            {fpsPreset === 'custom' && (
              <input className="input mt-2" type="number" min={0.01} max={120} step="any" value={fpsCustom} onChange={(e) => setFpsCustom(e.target.value)} aria-label="Custom FPS" />
            )}
          </Field>
        )}

        {mode === 'interval' && (
          <Field label="One frame every">
            <div className="flex flex-wrap gap-1.5">
              {INTERVAL_PRESETS.map((v) => (
                <button key={v} type="button" className={chip(intPreset === v)} onClick={() => setIntPreset(v)}>
                  {v}s
                </button>
              ))}
              <button type="button" className={chip(intPreset === 'custom')} onClick={() => setIntPreset('custom')}>
                Custom
              </button>
            </div>
            {intPreset === 'custom' && (
              <div className="relative mt-2">
                <input className="input pr-14" type="number" min={0.01} step="any" value={intCustom} onChange={(e) => setIntCustom(e.target.value)} aria-label="Custom interval in seconds" />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-neutral-400">seconds</span>
              </div>
            )}
          </Field>
        )}

        {mode === 'scene' && (
          <Field label="Scene detection sensitivity" hint={`${sensitivity}`}>
            <input
              type="range"
              className="range w-full"
              min={1}
              max={100}
              value={sensitivity}
              onChange={(e) => setSensitivity(parseInt(e.target.value, 10))}
              style={{ '--pct': `${sensitivity}%` } as CSSProperties}
              aria-label="Scene sensitivity"
            />
            <div className="mt-1 flex justify-between text-[11px] text-neutral-400">
              <span>Major cuts only</span>
              <span>Subtle changes</span>
            </div>
          </Field>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field label="Start" hint={<button type="button" className="hover:text-neutral-700" onClick={() => setStartText(formatTime(currentTime))}>use current</button>}>
            <input className={`input font-mono ${start === null ? 'border-red-300' : ''}`} value={startText} onChange={(e) => setStartText(e.target.value)} aria-label="Start timestamp" />
          </Field>
          <Field label="End" hint={<button type="button" className="hover:text-neutral-700" onClick={() => setEndText(formatTime(currentTime))}>use current</button>}>
            <input className={`input font-mono ${end === null ? 'border-red-300' : ''}`} value={endText} onChange={(e) => setEndText(e.target.value)} aria-label="End timestamp" />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Max frames">
            <input className="input" type="number" min={1} max={10000} value={maxFrames} onChange={(e) => setMaxFrames(e.target.value)} aria-label="Maximum frames" />
          </Field>
          <Field label="Format">
            <Segmented value={format} onChange={setFormat} options={[['jpg', 'JPG'], ['png', 'PNG']]} />
          </Field>
        </div>

        {format === 'jpg' && (
          <Field label="JPG quality" hint={`${quality}`}>
            <input
              type="range"
              className="range w-full"
              min={1}
              max={100}
              value={quality}
              onChange={(e) => setQuality(parseInt(e.target.value, 10))}
              style={{ '--pct': `${quality}%` } as CSSProperties}
              aria-label="JPG quality"
            />
          </Field>
        )}
      </fieldset>

      <div className="border-t border-neutral-200 px-4 py-3">
        {running && job ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 font-medium text-neutral-700">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> {job.count} frame{job.count === 1 ? '' : 's'} extracted
              </span>
              <span className="font-mono tabular-nums text-neutral-500">{Math.round(job.progress * 100)}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-neutral-100">
              <div className="h-full rounded-full bg-neutral-900 transition-[width] duration-300" style={{ width: `${Math.max(2, job.progress * 100)}%` }} />
            </div>
            <button className="btn btn-sm mt-1" onClick={onCancel}>
              <X className="h-3.5 w-3.5" /> Cancel
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {err && <p className="text-xs text-red-600">{err}</p>}
            <button className="btn btn-primary w-full" onClick={submit}>
              <Play className="h-3.5 w-3.5 fill-current" /> Start extraction
            </button>
            <p className="text-center text-[11px] text-neutral-400">
              {estimate !== null ? `≈ ${estimate} frame${estimate === 1 ? '' : 's'}` : 'Frame count depends on the video'}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
