/**
 * Capture the frame currently displayed by a <video> element at its native resolution.
 * Only the decoded video content is drawn (never the player chrome).
 */
export async function captureVideoFrame(
  video: HTMLVideoElement,
  format: 'jpg' | 'png',
  quality = 0.92,
): Promise<Blob> {
  const w = video.videoWidth
  const h = video.videoHeight
  if (!w || !h) throw new Error('The video is not ready yet.')
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available in this browser.')
  ctx.drawImage(video, 0, 0, w, h)
  const type = format === 'png' ? 'image/png' : 'image/jpeg'
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
  if (!blob) throw new Error('Could not encode the frame.')
  return blob
}

/** Wait until the element has presented the frame for the current position (after a seek). */
export function waitForSeek(video: HTMLVideoElement): Promise<void> {
  if (!video.seeking) return Promise.resolve()
  return new Promise((resolve) => video.addEventListener('seeked', () => resolve(), { once: true }))
}

export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
