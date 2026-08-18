export interface Peaks {
  min: Float32Array
  max: Float32Array
  /** Number of buckets (= min.length). */
  length: number
}

/**
 * Reduces raw PCM channel data into min/max buckets. Pure function:
 * no audio context, canvas or I/O involved, so it can be unit tested
 * anywhere and reused by any renderer.
 */
export function computePeaks(channels: readonly Float32Array[], bucketCount: number): Peaks {
  if (!Number.isInteger(bucketCount) || bucketCount <= 0) {
    throw new RangeError('bucketCount must be a positive integer')
  }
  const length = channels.reduce((max, channel) => Math.max(max, channel.length), 0)
  if (length === 0) {
    return { min: new Float32Array(0), max: new Float32Array(0), length: 0 }
  }
  const samplesPerBucket = Math.max(1, Math.ceil(length / bucketCount))
  const buckets = Math.ceil(length / samplesPerBucket)
  const min = new Float32Array(buckets).fill(Infinity)
  const max = new Float32Array(buckets).fill(-Infinity)
  for (let index = 0; index < length; index++) {
    const bucket = Math.min(buckets - 1, Math.floor(index / samplesPerBucket))
    for (const channel of channels) {
      const value = channel[index]
      if (value === undefined) continue
      const currentMin = min[bucket] as number
      const currentMax = max[bucket] as number
      if (value < currentMin) min[bucket] = value
      if (value > currentMax) max[bucket] = value
    }
  }
  for (let bucket = 0; bucket < buckets; bucket++) {
    if (!Number.isFinite(min[bucket])) {
      min[bucket] = 0
      max[bucket] = 0
    }
  }
  return { min, max, length: buckets }
}
