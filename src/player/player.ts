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

export interface PlayerEvents {
  state: PlaybackState
  /** Emitted on seek, pause and end-of-composition. */
  position: number
  /** A track was added, removed or updated. */
  track: { id: string }
  error: { id?: string; message: string }
}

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
    this.state = 'playing'
    this.events.emit('state', this.state)
    try {
      await this.engine.play(position, this.composition.duration)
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
    const clamped = this.clampPosition(position)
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
