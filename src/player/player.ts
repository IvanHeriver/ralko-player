import { Composition } from '../core/composition'
import { Emitter } from '../core/events'
import type { Track } from '../core/track'
import type { PlaybackState, TrackOptions } from '../core/types'
import type { AudioEngine, DecodedAudio } from '../engine/audioEngine'

export interface PlayerOptions {
  /** Audio backend. Defaults to the Tone.js engine. */
  engine: AudioEngine
  masterVolume?: number
}

export interface PlayerCreateOptions {
  masterVolume?: number
}

/** A loop region defined in composition time (seconds). */
export interface LoopRegion {
  start: number
  end: number
}

export interface PlayerEvents {
  state: PlaybackState
  /** Emitted on seek, pause and end-of-composition. */
  position: number
  /** A track was added, removed or updated. */
  track: { id: string }
  /** Emitted when the loop region changes (set or cleared). */
  loopRegion: LoopRegion | null
  error: { id?: string; message: string }
}

const MIN_LOOP_DURATION = 0.1

/**
 * High-level, framework-independent player API.
 *
 * Consumers never interact with Tone.js directly: the audio engine is
 * injected (or created via `RalkoPlayer.create`) and the timeline model
 * lives in the pure {@link Composition} class.
 */
export class RalkoPlayer {
  readonly composition: Composition
  private readonly engine: AudioEngine
  private readonly events = new Emitter<PlayerEvents>()
  private state: PlaybackState = 'idle'
  private loopRegion: LoopRegion | null = null

  /** Creates a player backed by the default (Tone.js) engine. */
  static async create(options: PlayerCreateOptions = {}): Promise<RalkoPlayer> {
    const { ToneAudioEngine } = await import('../engine/toneEngine')
    return new RalkoPlayer({ ...options, engine: new ToneAudioEngine() })
  }

  constructor(options: PlayerOptions) {
    this.composition = new Composition()
    this.engine = options.engine
    this.engine.updateMasterVolume(options.masterVolume ?? 1)
    this.engine.onEnded(() => {
      if (this.state !== 'playing') return
      this.state = 'paused'
      this.events.emit('state', this.state)
      this.events.emit('position', this.composition.duration)
    })
  }

  /** Adds a track to the composition and loads its audio into the engine. */
  async addTrack(options: TrackOptions): Promise<Track> {
    const track = this.composition.addTrack(options)
    try {
      const duration = await this.engine.addTrack(track)
      const updated = this.composition.setTrackDuration(track.id, duration)
      this.engine.updateTrack(updated)
      this.events.emit('track', { id: track.id })
      return updated
    } catch (error) {
      this.composition.removeTrack(track.id)
      const message = error instanceof Error ? error.message : String(error)
      this.events.emit('error', { id: track.id, message })
      throw error
    }
  }

  removeTrack(id: string): boolean {
    if (!this.composition.removeTrack(id)) return false
    this.engine.removeTrack(id)
    this.events.emit('track', { id })
    return true
  }

  /** Starts (or resumes) playback from the current position. */
  async play(): Promise<void> {
    if (this.state === 'playing') return
    if (this.composition.size === 0) throw new Error('Cannot play an empty composition')
    const position = this.clampPosition(this.engine.getPosition())
    const endPosition = this.loopRegion ? this.loopRegion.end : this.composition.duration
    this.state = 'playing'
    this.events.emit('state', this.state)
    try {
      await this.engine.play(position, endPosition)
    } catch (error) {
      this.state = 'paused'
      this.events.emit('state', this.state)
      this.events.emit('error', { message: error instanceof Error ? error.message : String(error) })
      throw error
    }
  }

  pause(): void {
    if (this.state !== 'playing') return
    this.engine.pause()
    this.state = 'paused'
    this.events.emit('state', this.state)
  }

  togglePlay(): Promise<void> | void {
    if (this.state === 'playing') {
      this.pause()
      return undefined
    }
    return this.play()
  }

  /** Pauses and resets the transport to the start of the composition. */
  stop(): void {
    this.engine.stop()
    if (this.state !== 'idle') {
      this.state = 'idle'
      this.events.emit('state', this.state)
    }
  }

  seek(position: number): void {
    let clamped = this.clampPosition(position)
    if (this.loopRegion) {
      clamped = Math.max(this.loopRegion.start, Math.min(this.loopRegion.end, clamped))
    }
    this.engine.seek(clamped)
    this.events.emit('position', this.engine.getPosition())
  }

  getPosition(): number {
    return this.engine.getPosition()
  }

  getState(): PlaybackState {
    return this.state
  }

  get duration(): number {
    return this.composition.duration
  }

  getTrack(id: string): Track | undefined {
    return this.composition.getTrack(id)
  }

  getTracks(): Track[] {
    return this.composition.getTracks()
  }

  /** Decodes a track's audio for offline processing (e.g. waveform peaks). */
  async getWaveformData(id: string): Promise<DecodedAudio> {
    const track = this.composition.getTrack(id)
    if (!track) throw new Error(`Unknown track "${id}"`)
    return this.engine.decodeAudio(track.url)
  }

  setMasterVolume(volume: number): void {
    this.engine.updateMasterVolume(clamp01(volume))
  }

  setTrackVolume(id: string, volume: number): void {
    this.composition.updateTrack(id, { volume: clamp01(volume) })
    this.syncTrack(id)
  }

  setTrackMuted(id: string, muted: boolean): void {
    this.composition.updateTrack(id, { muted })
    this.syncTrack(id)
  }

  setTrackSolo(id: string, solo: boolean): void {
    this.composition.updateTrack(id, { solo })
    this.syncTrack(id)
  }

  setTrackOffset(id: string, offset: number): void {
    this.composition.updateTrack(id, { offset })
    this.syncTrack(id)
  }

  setTrackPlayableStart(id: string, seconds: number): void {
    this.composition.updateTrack(id, { playableStart: seconds })
    this.syncTrack(id)
  }

  setTrackPlayableEnd(id: string, seconds: number | null): void {
    this.composition.updateTrack(id, { playableEnd: seconds })
    this.syncTrack(id)
  }

  /**
   * Sets the loop region in composition time. When set, playback will
   * loop between `start` and `end`. The values are clamped to the
   * composition bounds and `start` is forced ≤ `end`.
   */
  setLoopRegion(start: number, end: number): void {
    const duration = this.composition.duration
    const s = Math.max(0, Math.min(start, duration))
    const e = Math.max(s, Math.min(end, duration))
    if (e - s < MIN_LOOP_DURATION) return
    this.loopRegion = { start: s, end: e }
    this.engine.setLoopRegion(s, e)
    if (this.state === 'playing') {
      const pos = this.engine.getPosition()
      if (pos < s || pos > e) {
        const clamped = pos < s ? s : e
        this.engine.seek(clamped)
        this.events.emit('position', clamped)
      }
    }
    this.events.emit('loopRegion', this.loopRegion)
  }

  /** Clears the loop region. Playback continues to the end of the composition. */
  clearLoopRegion(): void {
    if (!this.loopRegion) return
    this.loopRegion = null
    this.engine.clearLoopRegion()
    this.events.emit('loopRegion', null)
  }

  /** Returns the current loop region, or `null` if none is set. */
  getLoopRegion(): LoopRegion | null {
    return this.loopRegion
  }

  on<K extends keyof PlayerEvents>(
    event: K,
    listener: (payload: PlayerEvents[K]) => void,
  ): () => void {
    return this.events.on(event, listener)
  }

  off<K extends keyof PlayerEvents>(event: K, listener: (payload: PlayerEvents[K]) => void): void {
    this.events.off(event, listener)
  }

  dispose(): void {
    this.engine.dispose()
    this.events.clear()
  }

  private syncTrack(id: string): void {
    const track = this.composition.getTrack(id)
    if (track) this.engine.updateTrack(track)
  }

  private clampPosition(position: number): number {
    if (!Number.isFinite(position)) return 0
    return Math.min(Math.max(position, 0), this.composition.duration)
  }
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}
