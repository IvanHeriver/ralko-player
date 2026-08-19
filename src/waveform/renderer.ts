import type { Peaks } from './peaks'

export interface WaveformStyle {
  color: string
  /** Color of the already-played portion (defaults to `color`). */
  playedColor?: string
  /** Fraction [0,1] of the waveform already played. */
  progress?: number
  /** Vertical scale of the waveform (0..1 of half the height). */
  amplitude?: number
  /**
   * Visible portion of the audio buffer as fractions [0,1] of the buffer,
   * e.g. `{ from: 0.25, to: 0.75 }` draws only the middle half. Defaults to
   * the whole buffer.
   */
  region?: { from: number; to: number }
}

export interface PlayheadStyle {
  color?: string
  width?: number
}

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

/**
 * Draws a min/max column waveform into the given canvas context.
 * `width`/`height` are in device pixels; the caller is responsible for
 * devicePixelRatio scaling.
 */
export function renderWaveform(
  ctx: CanvasRenderingContext2D,
  peaks: Peaks,
  width: number,
  height: number,
  style: WaveformStyle,
): void {
  ctx.clearRect(0, 0, width, height)
  const { min, max, length } = peaks
  if (length === 0 || width <= 0 || height <= 0) return

  const regionFrom = style.region ? clamp01(style.region.from) : 0
  const regionTo = style.region ? clamp01(style.region.to) : 1
  const regionLength = (regionTo - regionFrom) * length
  if (regionLength <= 0) return

  const center = height / 2
  const amplitude = (height / 2) * (style.amplitude ?? 0.9)
  const progressX = style.progress === undefined ? -1 : Math.round(clamp01(style.progress) * width)
  const baseColor = style.color
  const playedColor = style.playedColor ?? baseColor

  for (let x = 0; x < width; x++) {
    const bucketStart = regionFrom * length + (x * regionLength) / width
    const first = Math.min(length - 1, Math.floor(bucketStart))
    const last = Math.min(
      length,
      Math.max(first + 1, Math.ceil(bucketStart + regionLength / width)),
    )
    let lo = 0
    let hi = 0
    for (let bucket = first; bucket < last; bucket++) {
      const bucketMin = min[bucket] ?? 0
      const bucketMax = max[bucket] ?? 0
      if (bucketMin < lo) lo = bucketMin
      if (bucketMax > hi) hi = bucketMax
    }
    const top = center - hi * amplitude
    const bottom = center - lo * amplitude
    ctx.fillStyle = x <= progressX ? playedColor : baseColor
    ctx.fillRect(x, top, 1, Math.max(1, bottom - top))
  }
}

/** Draws a vertical playhead line at `x` (device pixels). */
export function renderPlayhead(
  ctx: CanvasRenderingContext2D,
  x: number,
  height: number,
  style: PlayheadStyle = {},
): void {
  const width = style.width ?? 2
  ctx.fillStyle = style.color ?? '#ffffff'
  ctx.fillRect(Math.round(x - width / 2), 0, width, height)
}
