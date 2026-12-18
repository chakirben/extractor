import { ChevronLeft, ChevronRight, Pause, Play, Volume1, Volume2, VolumeX } from 'lucide-react'
import { forwardRef, type CSSProperties } from 'react'
import type { VideoState } from '../hooks/useVideoState'
import { formatClock } from '../lib/time'

const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]

interface Props {
  src: string
  state: VideoState
  flash: number
  aspect: number
  onTogglePlay: () => void
  onSeek: (t: number) => void
  onStep: (frames: number) => void
  onVolume: (v: number) => void
  onMute: () => void
  onRate: (r: number) => void
}

export const VideoPlayer = forwardRef<HTMLVideoElement, Props>(function VideoPlayer(
  { src, state, flash, aspect, onTogglePlay, onSeek, onStep, onVolume, onMute, onRate },
  ref,
) {
  const pct = state.duration ? (state.currentTime / state.duration) * 100 : 0
  const vol = state.muted ? 0 : state.volume
  const VolIcon = vol === 0 ? VolumeX : vol < 0.5 ? Volume1 : Volume2

  return (
    <div className="card overflow-hidden">
      <div className="relative flex items-center justify-center bg-neutral-950" style={{ height: 'min(62vh, 640px)' }}>
        <video
          ref={ref}
          src={src}
          preload="auto"
          playsInline
          crossOrigin="anonymous"
          onClick={onTogglePlay}
          className="max-h-full max-w-full cursor-pointer"
          style={{ aspectRatio: aspect || undefined }}
        />
        {flash > 0 && <div key={flash} className="pointer-events-none absolute inset-0 animate-[flash_450ms_ease-out_forwards] bg-white" />}
      </div>

      <div className="flex flex-col gap-1 border-t border-neutral-200 px-3 pb-2 pt-2.5">
        <input
          type="range"
          className="range w-full"
          aria-label="Seek"
          min={0}
          max={state.duration || 0}
          step="any"
          value={state.currentTime}
          onChange={(e) => onSeek(parseFloat(e.target.value))}
          style={{ '--pct': `${pct}%` } as CSSProperties}
        />
        <div className="flex items-center gap-1">
          <button className="icon-btn" onClick={onTogglePlay} aria-label={state.paused ? 'Play' : 'Pause'} title="Play / Pause (Space)">
            {state.paused ? <Play className="h-4 w-4 fill-current" /> : <Pause className="h-4 w-4 fill-current" />}
          </button>
          <button className="icon-btn" onClick={() => onStep(-1)} aria-label="Previous frame" title="Previous frame (←)">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button className="icon-btn" onClick={() => onStep(1)} aria-label="Next frame" title="Next frame (→)">
            <ChevronRight className="h-4 w-4" />
          </button>
          <span className="ml-2 font-mono text-xs tabular-nums text-neutral-600">
            {formatClock(state.currentTime)} <span className="text-neutral-400">/ {formatClock(state.duration)}</span>
          </span>

          <div className="ml-auto flex items-center gap-1">
            <button className="icon-btn" onClick={onMute} aria-label={state.muted ? 'Unmute' : 'Mute'}>
              <VolIcon className="h-4 w-4" />
            </button>
            <input
              type="range"
              className="range w-20"
              aria-label="Volume"
              min={0}
              max={1}
              step={0.01}
              value={vol}
              onChange={(e) => onVolume(parseFloat(e.target.value))}
              style={{ '--pct': `${vol * 100}%` } as CSSProperties}
            />
            <select
              aria-label="Playback speed"
              title="Playback speed"
              className="ml-2 h-8 cursor-pointer rounded-md border border-neutral-200 bg-white px-1.5 text-xs font-medium text-neutral-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              value={state.rate}
              onChange={(e) => onRate(parseFloat(e.target.value))}
            >
              {RATES.map((r) => (
                <option key={r} value={r}>
                  {r}×
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </div>
  )
})
