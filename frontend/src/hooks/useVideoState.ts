import { useEffect, useRef, useState, type RefObject } from 'react'

export interface VideoState {
  currentTime: number
  duration: number
  paused: boolean
  volume: number
  muted: boolean
  rate: number
  seeking: boolean
  ready: boolean
}

type VideoWithRVFC = HTMLVideoElement & {
  requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number }) => void) => number
  cancelVideoFrameCallback?: (id: number) => void
}

/**
 * Mirrors the <video> element's state into React. While playing, time is refreshed every
 * animation frame so the millisecond display stays live. Also tracks the media time of the
 * frame actually on screen (requestVideoFrameCallback), used to label captures during playback.
 */
export function useVideoState(ref: RefObject<HTMLVideoElement>) {
  const [state, setState] = useState<VideoState>({
    currentTime: 0, duration: 0, paused: true, volume: 1, muted: false, rate: 1, seeking: false, ready: false,
  })
  const presentedTime = useRef<number | null>(null)

  useEffect(() => {
    const v = ref.current as VideoWithRVFC | null
    if (!v) return
    let raf = 0
    let vfc = 0
    const read = () =>
      setState({
        currentTime: v.currentTime,
        duration: Number.isFinite(v.duration) ? v.duration : 0,
        paused: v.paused,
        volume: v.volume,
        muted: v.muted,
        rate: v.playbackRate,
        seeking: v.seeking,
        ready: v.readyState >= 2,
      })
    const loop = () => {
      read()
      if (!v.paused) raf = requestAnimationFrame(loop)
    }
    const onPlay = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(loop)
    }
    const onFrame = (_now: number, meta: { mediaTime: number }) => {
      presentedTime.current = meta.mediaTime
      vfc = v.requestVideoFrameCallback!(onFrame)
    }
    if (v.requestVideoFrameCallback) vfc = v.requestVideoFrameCallback(onFrame)
    const events = ['loadedmetadata', 'loadeddata', 'durationchange', 'timeupdate', 'pause', 'seeking', 'seeked', 'volumechange', 'ratechange', 'ended']
    events.forEach((e) => v.addEventListener(e, read))
    v.addEventListener('play', onPlay)
    read()
    return () => {
      cancelAnimationFrame(raf)
      if (vfc && v.cancelVideoFrameCallback) v.cancelVideoFrameCallback(vfc)
      events.forEach((e) => v.removeEventListener(e, read))
      v.removeEventListener('play', onPlay)
    }
  }, [ref])

  return { state, presentedTime }
}
