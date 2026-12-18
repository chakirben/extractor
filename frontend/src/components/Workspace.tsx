import { Aperture, Layers, SkipForward } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, pollJob } from '../api/client'
import type { BulkRequest, BulkResult, Job, ProjectInfo } from '../api/types'
import { useFrames } from '../hooks/useFrames'
import { useToast } from '../hooks/useToast'
import { useVideoState } from '../hooks/useVideoState'
import { saveBlob, waitForSeek } from '../lib/capture'
import { formatTime } from '../lib/time'
import { BulkPanel } from './BulkPanel'
import { Gallery } from './Gallery'
import { TimestampInput } from './TimestampInput'
import { VideoPlayer } from './VideoPlayer'

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))

export function Workspace({ project }: { project: ProjectInfo }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const { state, presentedTime } = useVideoState(videoRef)
  const frames = useFrames()
  const toast = useToast()
  const [flash, setFlash] = useState(0)
  const [format, setFormat] = useState<'jpg' | 'png'>('png')
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkJob, setBulkJob] = useState<Job | null>(null)
  const [zipping, setZipping] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => void (alive.current = false)
  }, [])

  const fps = project.fps || 30
  const duration = state.duration || project.duration
  const aspect = project.width && project.height ? project.width / project.height : 16 / 9

  // ---------------------------------------------------------------- playback
  const togglePlay = useCallback(() => {
    const v = videoRef.current
    if (!v) return
    if (v.paused || v.ended) void v.play().catch(() => {})
    else v.pause()
  }, [])

  /** Precise seek; always leaves the video paused at exactly `t`. */
  const seekTo = useCallback((t: number) => {
    const v = videoRef.current
    if (!v) return
    v.pause()
    v.currentTime = Math.max(0, Math.min(t, v.duration || t))
  }, [])

  const step = useCallback(
    (n: number) => {
      const v = videoRef.current
      if (!v) return
      const idx = Math.floor(v.currentTime * fps + 1e-3)
      // Land just inside the target frame so rounding never shows the neighbour.
      seekTo(Math.max(0, (idx + n) / fps + 1e-4))
    },
    [fps, seekTo],
  )

  // ------------------------------------------------------------ manual frame
  // Frames are cut by FFmpeg from the original file (lossless, exact colours),
  // not drawn from the browser's <video> element.
  const [extracting, setExtracting] = useState(false)
  const extract = useCallback(
    async (last = false) => {
      const v = videoRef.current
      if (!v || v.readyState < 1) return toast('The video is not ready yet.', 'error')
      setExtracting(true)
      try {
        if (!last) {
          if (v.seeking) await waitForSeek(v)
        }
        const t = last ? duration : !v.paused && presentedTime.current != null ? presentedTime.current : v.currentTime
        if (last) v.pause()
        setFlash((f) => f + 1)
        const saved = await api.extractExact(project.id, { timestamp: t, last, format, quality: 95 })
        if (!alive.current) return
        frames.add([saved])
        if (last) seekTo(saved.timestamp + 1e-4)
        toast(
          `${last ? 'Last frame' : 'Frame'} captured at ${formatTime(saved.timestamp)} (${project.width}×${project.height}, lossless ${saved.format.toUpperCase()})`,
          'success',
        )
      } catch (e) {
        toast(e instanceof Error ? e.message : 'Could not capture the frame.', 'error')
      } finally {
        if (alive.current) setExtracting(false)
      }
    },
    [duration, format, frames, presentedTime, project.height, project.id, project.width, seekTo, toast],
  )

  // ---------------------------------------------------------- keyboard keys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return
      if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        const dir = e.key === 'ArrowLeft' ? -1 : 1
        if (e.shiftKey) seekTo((videoRef.current?.currentTime ?? 0) + dir)
        else step(dir)
      } else if (e.key === 'e' || e.key === 'E') {
        e.preventDefault()
        void extract()
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault()
        void extract(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [extract, seekTo, step, togglePlay])

  // ------------------------------------------------------------------- bulk
  const startBulk = async (req: BulkRequest) => {
    try {
      const { jobId } = await api.startBulk(project.id, req)
      const job = await pollJob<BulkResult>(jobId, (j) => alive.current && setBulkJob(j))
      if (!alive.current) return
      const added = job.result?.frames ?? []
      frames.add(added)
      const skipped = job.result?.skipped ? ` (${job.result.skipped} duplicates skipped)` : ''
      if (job.status === 'done') toast(added.length ? `Added ${added.length} frames${skipped}` : `No new frames found${skipped}`, added.length ? 'success' : 'info')
      else if (job.status === 'cancelled') toast(`Extraction cancelled · kept ${added.length} frames`, 'info')
      else toast(job.error ?? 'Bulk extraction failed.', 'error')
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Bulk extraction failed.', 'error')
    } finally {
      if (alive.current) setBulkJob(null)
    }
  }
  const cancelBulk = () => bulkJob && void api.cancelJob(bulkJob.id).catch(() => {})

  // ---------------------------------------------------------------- gallery
  const deleteIds = async (ids: string[]) => {
    const real = ids.filter((id) => !id.startsWith('tmp-'))
    frames.remove(ids)
    if (real.length) await api.deleteFrames(project.id, real).catch(() => toast('Could not delete on the server.', 'error'))
  }
  const deleteSelected = () => {
    const ids = [...frames.selected]
    if (ids.length > 1 && !window.confirm(`Delete ${ids.length} selected frames?`)) return
    void deleteIds(ids)
  }
  const clearGallery = async () => {
    if (!window.confirm(`Remove all ${frames.frames.length} frames from the gallery?`)) return
    frames.clear()
    await api.clearFrames(project.id).catch(() => toast('Could not clear frames on the server.', 'error'))
  }
  const downloadSelected = async () => {
    const ids = frames.frames.filter((f) => frames.selected.has(f.id) && !f.pending).map((f) => f.id)
    if (!ids.length) return
    setZipping(true)
    try {
      const { blob, filename } = await api.downloadZip(project.id, ids)
      saveBlob(blob, filename)
      toast(`ZIP ready · ${ids.length} frame${ids.length === 1 ? '' : 's'}`, 'success')
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not create the ZIP.', 'error')
    } finally {
      setZipping(false)
    }
  }
  const jumpTo = (t: number) => {
    seekTo(t)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-8 px-6 py-5">
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <VideoPlayer
            ref={videoRef}
            src={project.videoUrl}
            state={state}
            flash={flash}
            aspect={aspect}
            onTogglePlay={togglePlay}
            onSeek={(t) => {
              const v = videoRef.current
              if (v) v.currentTime = t
            }}
            onStep={step}
            onVolume={(vol) => {
              const v = videoRef.current
              if (v) {
                v.volume = vol
                v.muted = vol === 0
              }
            }}
            onMute={() => {
              const v = videoRef.current
              if (v) v.muted = !v.muted
            }}
            onRate={(r) => {
              const v = videoRef.current
              if (v) v.playbackRate = r
            }}
          />

          <div className="card flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
            <span className="text-xs font-medium text-neutral-500">Go to</span>
            <TimestampInput time={state.currentTime} duration={duration} onSubmit={seekTo} />
            <span className="hidden text-[11px] text-neutral-400 sm:inline">mm : ss : ms · Enter ↵</span>

            <div className="ml-auto flex items-center gap-2">
              <div className="flex rounded-lg bg-neutral-100 p-0.5" role="radiogroup" aria-label="Frame format">
                {(['jpg', 'png'] as const).map((f) => (
                  <button
                    key={f}
                    role="radio"
                    aria-checked={format === f}
                    onClick={() => setFormat(f)}
                    className={`h-8 rounded-md px-2.5 text-xs font-semibold uppercase transition-colors ${
                      format === f ? 'bg-white text-neutral-900 shadow-sm' : 'text-neutral-500 hover:text-neutral-800'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <button
                className="btn btn-primary"
                onClick={() => void extract()}
                disabled={extracting}
                title="Extract the current frame, lossless (E)"
              >
                <Aperture className="h-4 w-4" /> Extract Frame
              </button>
              <button
                className="btn"
                onClick={() => void extract(true)}
                disabled={extracting}
                title="Extract the real last frame of the video, lossless (L)"
              >
                <SkipForward className="h-4 w-4" /> Last Frame
              </button>
              <button
                className={`btn ${bulkOpen ? 'border-neutral-400 bg-neutral-100' : ''}`}
                onClick={() => setBulkOpen((o) => !o)}
                aria-expanded={bulkOpen}
              >
                <Layers className="h-4 w-4" /> Bulk Extract
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-[11px] text-neutral-400">
            <span>
              {project.width}×{project.height} · {+fps.toFixed(3)} fps · {formatTime(duration)}
            </span>
            <span className="ml-auto">Space play/pause · ←/→ frame step · Shift+←/→ 1 s · E extract · L last frame</span>
          </div>
        </div>

        {(bulkOpen || bulkJob) && (
          <aside className="w-full shrink-0 lg:w-[320px]">
            <BulkPanel
              duration={duration}
              fps={project.fps}
              currentTime={state.currentTime}
              job={bulkJob}
              onStart={(req) => void startBulk(req)}
              onCancel={cancelBulk}
              onClose={() => setBulkOpen(false)}
            />
          </aside>
        )}
      </div>

      <Gallery
        frames={frames}
        aspect={aspect}
        zipping={zipping}
        onDownloadSelected={() => void downloadSelected()}
        onDeleteSelected={deleteSelected}
        onDelete={(id) => void deleteIds([id])}
        onClear={() => void clearGallery()}
        onJump={jumpTo}
      />
    </main>
  )
}
