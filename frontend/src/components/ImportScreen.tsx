import { Film, Link2, Loader2, Upload, X } from 'lucide-react'
import { useRef, useState, type DragEvent, type FormEvent } from 'react'
import type { Job } from '../api/types'

const ACCEPT = '.mp4,.webm,.mov,.m4v,.mkv,.avi,video/mp4,video/webm,video/quicktime'
const EXT_OK = /\.(mp4|webm|mov|m4v|mkv|avi)$/i

export interface ImportProgress {
  stage: 'upload' | 'job'
  fraction: number
  message: string
  job?: Job
}

interface Props {
  busy: ImportProgress | null
  error: string | null
  ytdlpAvailable: boolean | null
  onFile: (file: File) => void
  onUrl: (url: string) => void
  onCancel: () => void
  onError: (msg: string) => void
}

export function ImportScreen({ busy, error, ytdlpAvailable, onFile, onUrl, onCancel, onError }: Props) {
  const [drag, setDrag] = useState(false)
  const [url, setUrl] = useState('')
  const input = useRef<HTMLInputElement>(null)

  const pick = (file?: File | null) => {
    if (!file) return
    if (!EXT_OK.test(file.name)) return onError('Unsupported file type. Please choose an MP4, WebM or MOV video.')
    onFile(file)
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDrag(false)
    if (!busy) pick(e.dataTransfer.files?.[0])
  }
  const submitUrl = (e: FormEvent) => {
    e.preventDefault()
    const value = url.trim()
    if (!value) return
    try {
      const u = new URL(value)
      if (!/^https?:$/.test(u.protocol)) throw new Error()
    } catch {
      return onError('Please enter a valid http(s) video URL.')
    }
    onUrl(value)
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-6 py-14">
      <div className="text-center">
        <h1 className="text-2xl font-semibold tracking-tight">Extract frames from any video</h1>
        <p className="mt-2 text-sm text-neutral-500">Upload a file or paste a link, then capture frames one by one or in bulk.</p>
      </div>

      {busy ? (
        <div className="card p-6">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-neutral-500" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{busy.message}</div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-100">
                <div
                  className="h-full rounded-full bg-neutral-900 transition-[width] duration-300"
                  style={{ width: `${Math.max(2, Math.round(busy.fraction * 100))}%` }}
                />
              </div>
            </div>
            <span className="w-10 text-right font-mono text-xs tabular-nums text-neutral-500">{Math.round(busy.fraction * 100)}%</span>
            <button className="btn btn-sm" onClick={onCancel}>
              <X className="h-3.5 w-3.5" /> Cancel
            </button>
          </div>
        </div>
      ) : (
        <>
          <div
            role="button"
            tabIndex={0}
            onClick={() => input.current?.click()}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setDrag(true)
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={onDrop}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-16 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
              drag ? 'border-blue-500 bg-blue-50/60' : 'border-neutral-300 bg-white hover:border-neutral-400'
            }`}
          >
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-100">
              <Film className="h-6 w-6 text-neutral-600" />
            </div>
            <div className="text-base font-medium">Drop a video here</div>
            <div className="mt-1 text-sm text-neutral-500">MP4, WebM or MOV</div>
            <span className="btn btn-primary mt-5">
              <Upload className="h-4 w-4" /> Browse files
            </span>
            <input
              ref={input}
              type="file"
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => {
                pick(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </div>

          <div className="flex items-center gap-3 text-xs text-neutral-400">
            <div className="h-px flex-1 bg-neutral-200" /> or import from a link <div className="h-px flex-1 bg-neutral-200" />
          </div>

          <form onSubmit={submitUrl} className="flex gap-2">
            <div className="relative flex-1">
              <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input
                className="input pl-9"
                type="url"
                inputMode="url"
                placeholder="https://www.youtube.com/shorts/…  ·  TikTok  ·  direct .mp4 link"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                aria-label="Video URL"
              />
            </div>
            <button className="btn btn-primary" type="submit" disabled={!url.trim()}>
              Load video
            </button>
          </form>
          {ytdlpAvailable === false && (
            <p className="-mt-3 text-xs text-amber-600">URL import is unavailable: yt-dlp is not installed on the server.</p>
          )}
        </>
      )}

      {error && !busy && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}
    </div>
  )
}
