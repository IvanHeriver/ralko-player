import type { Track } from './track'

export type TrackPhase = 'before' | 'playing' | 'after'

export interface TrackStateAtTime {
  phase: TrackPhase
  audible: boolean
  /** Seconds into the audio buffer (`compositionTime - offset`). */
  audioTime: number
}

/**
 * Plan describing how a track must be started when the transport starts
 * at `compositionTime`. All values are in seconds.
 */
export interface TrackPlaybackPlan {
  audible: boolean
  phase: TrackPhase
  /** Seconds to wait until the audible portion begins (0 when already audible). */
  startDelay: number
  /** Seconds into the audio buffer at which playback begins. */
  bufferOffset: number
  /** Seconds of audible content to play (Infinity when the end is unknown). */
  duration: number
}

export function compositionToAudioTime(position: number, track: Track): number {
  return position - track.offset
}

export function audioToCompositionTime(audioTime: number, track: Track): number {
  return audioTime + track.offset
}

export function getTrackStateAt(position: number, track: Track): TrackStateAtTime {
  const audioTime = compositionToAudioTime(position, track)
  if (position >= track.audibleEnd) return { phase: 'after', audible: false, audioTime }
  if (position < track.audibleStart) return { phase: 'before', audible: false, audioTime }
  return { phase: 'playing', audible: true, audioTime }
}

export function getTrackPlaybackPlan(position: number, track: Track): TrackPlaybackPlan {
  if (position >= track.audibleEnd) {
    return { audible: false, phase: 'after', startDelay: 0, bufferOffset: 0, duration: 0 }
  }
  if (position < track.audibleStart) {
    const playableEnd = track.playableEnd ?? track.duration
    return {
      audible: true,
      phase: 'before',
      startDelay: track.audibleStart - position,
      bufferOffset: track.playableStart,
      duration: playableEnd === null ? Infinity : playableEnd - track.playableStart,
    }
  }
  const bufferOffset = compositionToAudioTime(position, track)
  const playableEnd = track.playableEnd ?? track.duration
  return {
    audible: true,
    phase: 'playing',
    startDelay: 0,
    bufferOffset,
    duration: playableEnd === null ? Infinity : playableEnd - bufferOffset,
  }
}
