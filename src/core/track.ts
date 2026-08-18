import type { TrackOptions } from './types'

export interface TrackValues {
  id: string
  name: string
  url: string
  offset: number
  playableStart: number
  playableEnd: number | null
  volume: number
  muted: boolean
  solo: boolean
  /** Known duration of the audio file in seconds, if decoded. */
  duration: number | null
}

/**
 * Immutable description of a single audio track on a composition timeline.
 * All time values are in seconds.
 *
 * - `offset`: composition time at which the audio starts (may be negative).
 * - `playableStart` / `playableEnd`: audible window inside the audio file.
 */
export class Track {
  readonly id: string
  readonly name: string
  readonly url: string
  readonly offset: number
  readonly playableStart: number
  readonly playableEnd: number | null
  readonly volume: number
  readonly muted: boolean
  readonly solo: boolean
  readonly duration: number | null

  constructor(values: TrackValues) {
    if (!values.id) throw new Error('Track id must be a non-empty string')
    if (!Number.isFinite(values.offset)) throw new RangeError('offset must be a finite number')
    if (!Number.isFinite(values.playableStart))
      throw new RangeError('playableStart must be a finite number')
    if (values.playableStart < 0) throw new RangeError('playableStart must be >= 0')
    if (values.playableEnd !== null && !Number.isFinite(values.playableEnd)) {
      throw new RangeError('playableEnd must be a finite number or null')
    }
    if (values.playableEnd !== null && values.playableEnd <= values.playableStart) {
      throw new RangeError('playableEnd must be greater than playableStart')
    }
    if (values.duration !== null && !Number.isFinite(values.duration)) {
      throw new RangeError('duration must be a finite number or null')
    }
    if (values.duration !== null && values.duration < 0)
      throw new RangeError('duration must be >= 0')

    this.id = values.id
    this.name = values.name
    this.url = values.url
    this.offset = values.offset
    this.playableStart = values.playableStart
    this.playableEnd = values.playableEnd
    this.volume = clamp(values.volume, 0, 1)
    this.muted = values.muted
    this.solo = values.solo
    this.duration = values.duration
  }

  static fromOptions(options: TrackOptions): Track {
    return new Track({
      id: options.id ?? '',
      name: options.name ?? options.url,
      url: options.url,
      offset: options.offset ?? 0,
      playableStart: options.playableStart ?? 0,
      playableEnd: options.playableEnd ?? null,
      volume: options.volume ?? 1,
      muted: options.muted ?? false,
      solo: options.solo ?? false,
      duration: null,
    })
  }

  /** First composition time (seconds) at which this track is audible. */
  get audibleStart(): number {
    return this.offset + this.playableStart
  }

  /**
   * First composition time at which this track is no longer audible.
   * `Infinity` when neither `playableEnd` nor `duration` is known yet
   * (the track plays to the end of its audio).
   */
  get audibleEnd(): number {
    const end = this.playableEnd ?? this.duration
    if (end === null) return Infinity
    return this.offset + end
  }

  /** Returns a copy of this track with the given fields replaced. */
  with(patch: Partial<Omit<TrackValues, 'id'>>): Track {
    return new Track({
      id: this.id,
      name: patch.name ?? this.name,
      url: patch.url ?? this.url,
      offset: patch.offset ?? this.offset,
      playableStart: patch.playableStart ?? this.playableStart,
      playableEnd: hasOwn(patch, 'playableEnd')
        ? (patch.playableEnd as number | null)
        : this.playableEnd,
      volume: patch.volume ?? this.volume,
      muted: patch.muted ?? this.muted,
      solo: patch.solo ?? this.solo,
      duration: hasOwn(patch, 'duration') ? (patch.duration as number | null) : this.duration,
    })
  }
}

function hasOwn(patch: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(patch, key)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}
