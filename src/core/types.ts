export interface TrackOptions {
  /** Unique id. Auto-generated (`track-1`, `track-2`, ...) when omitted. */
  id?: string
  /** Human-readable name. Defaults to the url. */
  name?: string
  /** Audio source (URL, path, data uri, blob). */
  url: string
  /**
   * Composition time (seconds) at which the audio starts playing.
   * Positive: audio starts after composition time 0. Negative: audio
   * starts before composition time 0 (it is already playing when the
   * transport reaches 0). Default: 0.
   */
  offset?: number
  /** First audible second within the audio file. Default: 0. */
  playableStart?: number
  /**
   * Last audible second within the audio file, or `null` to play through
   * the end of the audio. Must be greater than `playableStart`.
   * Default: `null`.
   */
  playableEnd?: number | null
  /** Gain of this track, clamped to [0, 1]. Default: 1. */
  volume?: number
  /** Mutes the track. Default: false. */
  muted?: boolean
  /** Solos the track (only soloed tracks are audible). Default: false. */
  solo?: boolean
}

export type PlaybackState = 'idle' | 'playing' | 'paused'
