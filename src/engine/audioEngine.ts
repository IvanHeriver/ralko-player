import type { Track } from '../core/track'

export interface DecodedAudio {
  channels: readonly Float32Array[]
  sampleRate: number
  duration: number
}

/**
 * Audio backend contract. RalkoPlayer only talks to this interface;
 * consumers never touch Tone.js directly. The default implementation is
 * {@link ToneAudioEngine}; tests use fakes.
 */
export interface AudioEngine {
  /** Loads the track's audio. Resolves with the decoded duration in seconds. */
  addTrack(track: Track): Promise<number>
  removeTrack(trackId: string): void
  /** Applies all playable bounds, gain, mute and solo settings for a track. */
  updateTrack(track: Track): void
  updateMasterVolume(volume: number): void
  /** Starts playback from `position`, stopping automatically at `endPosition`. */
  play(position: number, endPosition: number): Promise<void>
  pause(): void
  /** Pauses and resets the transport to 0. */
  stop(): void
  /**
   * Moves the transport to `position`. While playing, in-flight
   * scheduling is re-planned from the new position.
   */
  seek(position: number): void
  getPosition(): number
  getPlaying(): boolean
  /** Decodes an audio URL for offline use (e.g. waveform peaks). */
  decodeAudio(url: string): Promise<DecodedAudio>
  /** Registers a callback fired when the transport reaches the end position. */
  onEnded(callback: () => void): () => void
  /**
   * Sets a loop region. When set, the engine loops playback between `start`
   * and `end` (composition time) instead of stopping at `endPosition`.
   * Pass `null` to clear the loop.
   */
  setLoopRegion(start: number, end: number): void
  clearLoopRegion(): void
  dispose(): void
}
