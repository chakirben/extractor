export interface ProjectInfo {
  id: string
  name: string
  videoUrl: string
  duration: number
  width: number
  height: number
  fps: number
}

export interface FrameItem {
  id: string
  timestamp: number
  format: 'jpg' | 'png'
  source: 'manual' | 'bulk'
  url: string
  thumbUrl: string
  /** True while a manual capture is still uploading (url is a local blob URL). */
  pending?: boolean
}

export type JobStatus = 'running' | 'done' | 'error' | 'cancelled'

export interface Job<T = unknown> {
  id: string
  kind: string
  status: JobStatus
  progress: number
  message: string
  count: number
  result: T | null
  error: string | null
}

export interface BulkResult {
  frames: FrameItem[]
  skipped: number
}

export type BulkMode = 'fps' | 'interval' | 'scene'

export interface BulkRequest {
  mode: BulkMode
  value: number
  sensitivity: number
  start: number
  end: number
  maxFrames: number
  format: 'jpg' | 'png'
  quality: number
}
