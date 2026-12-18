import { Check, CheckSquare, Download, Loader2, Maximize2, Square, Trash2, X, ChevronLeft, ChevronRight, ImageOff } from 'lucide-react'
import { useEffect, useState, type MouseEvent } from 'react'
import type { FrameItem } from '../api/types'
import type { FramesApi } from '../hooks/useFrames'
import { fileTime, formatTime } from '../lib/time'

interface Props {
  frames: FramesApi
  aspect: number
  zipping: boolean
  onDownloadSelected: () => void
  onDeleteSelected: () => void
  onDelete: (id: string) => void
  onClear: () => void
  onJump: (t: number) => void
}

export function Gallery({ frames, aspect, zipping, onDownloadSelected, onDeleteSelected, onDelete, onClear, onJump }: Props) {
  const [preview, setPreview] = useState<number | null>(null)
  const total = frames.frames.length
  const selected = frames.selected.size
  const allSelected = total > 0 && selected === total
  const portrait = aspect > 0 && aspect < 1

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-baseline gap-2">
          <h2 className="text-base font-semibold">Extracted Frames</h2>
          <span className="text-sm text-neutral-500">
            {total} frame{total === 1 ? '' : 's'}
            {selected > 0 && <span className="text-blue-600"> · {selected} selected</span>}
          </span>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button className="btn btn-sm btn-ghost" disabled={!total} onClick={allSelected ? frames.deselectAll : frames.selectAll}>
            {allSelected ? <Square className="h-3.5 w-3.5" /> : <CheckSquare className="h-3.5 w-3.5" />}
            {allSelected ? 'Deselect all' : 'Select all'}
          </button>
          {selected > 0 && !allSelected && (
            <button className="btn btn-sm btn-ghost" onClick={frames.deselectAll}>
              <Square className="h-3.5 w-3.5" /> Deselect all
            </button>
          )}
          <button className="btn btn-sm btn-ghost btn-danger" disabled={!selected} onClick={onDeleteSelected}>
            <Trash2 className="h-3.5 w-3.5" /> Delete selected
          </button>
          <button className="btn btn-sm btn-ghost" disabled={!total} onClick={onClear}>
            <X className="h-3.5 w-3.5" /> Clear gallery
          </button>
          <button className="btn btn-sm btn-primary" disabled={!selected || zipping} onClick={onDownloadSelected}>
            {zipping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            Download selected{selected ? ` (${selected})` : ''}
          </button>
        </div>
      </div>

      {total === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-neutral-300 bg-white py-14 text-center">
          <ImageOff className="mb-3 h-6 w-6 text-neutral-400" />
          <p className="text-sm font-medium text-neutral-700">No frames yet</p>
          <p className="mt-1 text-sm text-neutral-500">Use Extract Frame or Bulk Extract to add frames here.</p>
        </div>
      ) : (
        <>
          <div
            className="grid gap-3"
            style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${portrait ? 130 : 200}px, 1fr))` }}
          >
            {frames.frames.map((f, i) => (
              <FrameCard
                key={f.id}
                frame={f}
                aspect={aspect}
                selected={frames.selected.has(f.id)}
                onToggle={(e) => frames.toggle(f.id, e.shiftKey)}
                onDelete={() => onDelete(f.id)}
                onPreview={() => setPreview(i)}
                onJump={() => onJump(f.timestamp)}
              />
            ))}
          </div>
          <p className="text-xs text-neutral-400">Tip: Shift-click to select a range. Click a timestamp to jump to it in the video.</p>
        </>
      )}

      {preview !== null && frames.frames[preview] && (
        <Lightbox frames={frames.frames} index={preview} onIndex={setPreview} onClose={() => setPreview(null)} />
      )}
    </section>
  )
}

interface CardProps {
  frame: FrameItem
  aspect: number
  selected: boolean
  onToggle: (e: MouseEvent) => void
  onDelete: () => void
  onPreview: () => void
  onJump: () => void
}

function FrameCard({ frame, aspect, selected, onToggle, onDelete, onPreview, onJump }: CardProps) {
  const stop = (fn: () => void) => (e: MouseEvent) => {
    e.stopPropagation()
    fn()
  }
  return (
    <div
      onClick={onToggle}
      onDoubleClick={stop(onPreview)}
      className={`group relative cursor-pointer select-none overflow-hidden rounded-xl border bg-white transition-shadow ${
        selected ? 'border-blue-500 ring-2 ring-blue-500/30' : 'border-neutral-200 hover:border-neutral-300 hover:shadow-sm'
      }`}
    >
      <div className="relative bg-neutral-100" style={{ aspectRatio: aspect || 16 / 9 }}>
        <img
          src={frame.thumbUrl}
          alt={`Frame at ${formatTime(frame.timestamp)}`}
          loading="lazy"
          decoding="async"
          draggable={false}
          className={`h-full w-full object-contain transition-opacity ${frame.pending ? 'opacity-60' : ''}`}
        />
        <button
          role="checkbox"
          aria-checked={selected}
          aria-label={selected ? 'Unselect frame' : 'Select frame'}
          onClick={(e) => {
            e.stopPropagation()
            onToggle(e)
          }}
          className={`absolute left-2 top-2 flex h-5 w-5 items-center justify-center rounded-md border shadow-sm transition-colors ${
            selected ? 'border-blue-600 bg-blue-600 text-white' : 'border-white/80 bg-black/25 text-transparent backdrop-blur-sm hover:bg-black/40'
          }`}
        >
          <Check className="h-3.5 w-3.5" strokeWidth={3} />
        </button>
        {frame.pending && <Loader2 className="absolute right-2 top-2 h-4 w-4 animate-spin text-white drop-shadow" />}
        <div className="absolute right-1.5 top-1.5 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <button className="flex h-7 w-7 items-center justify-center rounded-md bg-white/90 text-neutral-700 shadow-sm hover:bg-white" title="Preview" aria-label="Preview frame" onClick={stop(onPreview)}>
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          {!frame.pending && (
            <a
              className="flex h-7 w-7 items-center justify-center rounded-md bg-white/90 text-neutral-700 shadow-sm hover:bg-white"
              title="Download"
              aria-label="Download frame"
              href={`${frame.url}?download=1`}
              download={`frame_${fileTime(frame.timestamp)}.${frame.format}`}
              onClick={(e) => e.stopPropagation()}
            >
              <Download className="h-3.5 w-3.5" />
            </a>
          )}
          <button className="flex h-7 w-7 items-center justify-center rounded-md bg-white/90 text-red-600 shadow-sm hover:bg-white" title="Delete" aria-label="Delete frame" onClick={stop(onDelete)} disabled={frame.pending}>
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      <div className="flex items-center justify-between px-2.5 py-1.5">
        <button className="font-mono text-xs tabular-nums text-neutral-700 hover:text-blue-600 hover:underline" title="Jump to this time" onClick={stop(onJump)}>
          {formatTime(frame.timestamp)}
        </button>
        <span className="text-[10px] font-medium uppercase tracking-wide text-neutral-400">
          {frame.source === 'manual' ? 'Manual' : 'Bulk'} · {frame.format}
        </span>
      </div>
    </div>
  )
}

function Lightbox({ frames, index, onIndex, onClose }: { frames: FrameItem[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const frame = frames[index]
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1)
      if (e.key === 'ArrowRight' && index < frames.length - 1) onIndex(index + 1)
      e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [index, frames.length, onClose, onIndex])

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-neutral-950/90 backdrop-blur-sm" onClick={onClose}>
      <div className="flex items-center justify-between px-5 py-3 text-sm text-neutral-200" onClick={(e) => e.stopPropagation()}>
        <span className="font-mono tabular-nums">
          {formatTime(frame.timestamp)} <span className="text-neutral-500">· {index + 1} / {frames.length}</span>
        </span>
        <button className="icon-btn text-neutral-300 hover:bg-white/10 hover:text-white" onClick={onClose} aria-label="Close preview">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-16 pb-8">
        <img src={frame.url} alt="" className="max-h-full max-w-full rounded-md object-contain" onClick={(e) => e.stopPropagation()} />
        {index > 0 && (
          <button className="absolute left-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20" onClick={(e) => { e.stopPropagation(); onIndex(index - 1) }} aria-label="Previous">
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}
        {index < frames.length - 1 && (
          <button className="absolute right-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20" onClick={(e) => { e.stopPropagation(); onIndex(index + 1) }} aria-label="Next">
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>
    </div>
  )
}
