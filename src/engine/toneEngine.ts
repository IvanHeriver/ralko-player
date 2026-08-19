import {
  Gain,
  Player,
  ToneAudioBuffer,
  getDestination,
  getTransport,
  start as toneStart,
} from 'tone'
import type { Track } from '../core/track'
import { getTrackPlaybackPlan } from '../core/scheduling'
import type { AudioEngine, DecodedAudio } from './audioEngine'

interface EngineTrack {
  player: Player
  gain: Gain
  bounds: Track
  volume: number
  muted: boolean
  solo: boolean
}

/**
 * Convert a perceptual volume [0,1] to a linear gain value.
 * Uses a power curve (cubic) to match human hearing perception.
 */
function perceptualToLinear(volume: number): number {
  return volume * volume * volume
}

/**
 * Tone.js-backed audio engine.
 *
 * Playback is scheduled sample-accurately against Tone's transport:
 * every track start is planned from the composition position via
 * `getTrackPlaybackPlan`, so offsets and playable windows are honored
 * even for starts that lie in the future (positive offsets).
 */
export class ToneAudioEngine implements AudioEngine {
  private readonly master: Gain
  private readonly tracks = new Map<string, EngineTrack>()
  private position = 0
  private playing = false
  /** compositionPosition = transport.seconds + transportOffset */
  private transportOffset = 0
  private endPosition = 0
  private fullEndPosition = 0
  private endStopId: number | null = null
  private endedCallback: (() => void) | null = null
  private loopStart = 0
  private loopEnd = 0

  constructor(masterVolume = 1) {
    this.master = new Gain(masterVolume)
    this.master.connect(getDestination())
  }

  async addTrack(track: Track): Promise<number> {
    const player = new Player({ loop: false })
    const gain = new Gain(0)
    player.connect(gain)
    gain.connect(this.master)
    try {
      await player.load(track.url)
    } catch (error) {
      player.dispose()
      gain.dispose()
      throw error
    }
    this.tracks.set(track.id, {
      player,
      gain,
      bounds: track,
      volume: track.volume,
      muted: track.muted,
      solo: track.solo,
    })
    this.applyAudibility()
    if (this.playing) this.scheduleAll(this.getPosition())
    return player.buffer?.duration ?? 0
  }

  removeTrack(trackId: string): void {
    const entry = this.tracks.get(trackId)
    if (!entry) return
    entry.player.stop()
    this.tracks.delete(trackId)
    entry.player.dispose()
    entry.gain.dispose()
    this.applyAudibility()
  }

  updateTrack(track: Track): void {
    const entry = this.tracks.get(track.id)
    if (!entry) return
    entry.bounds = track
    entry.volume = track.volume
    entry.muted = track.muted
    entry.solo = track.solo
    this.applyAudibility()
    if (this.playing) this.scheduleAll(this.getPosition())
  }

  updateMasterVolume(volume: number): void {
    this.master.gain.rampTo(perceptualToLinear(volume), 0.02)
  }

  async play(position: number, endPosition: number): Promise<void> {
    await toneStart()
    if (this.playing) return
    this.position = position
    this.endPosition = endPosition
    this.fullEndPosition = endPosition
    this.playing = true
    const now = getTransport().seconds
    this.transportOffset = position - now
    this.scheduleAll(position)
    this.scheduleEnd()
    getTransport().start()
  }

  pause(): void {
    if (!this.playing) return
    this.position = this.getPosition()
    this.playing = false
    getTransport().pause()
    this.stopPlayers()
  }

  stop(): void {
    this.pause()
    this.position = 0
  }

  seek(position: number): void {
    this.position = position
    if (!this.playing) return
    const now = getTransport().seconds
    this.transportOffset = position - now
    this.scheduleAll(position)
    this.scheduleEnd()
  }

  getPosition(): number {
    return this.playing ? getTransport().seconds + this.transportOffset : this.position
  }

  getPlaying(): boolean {
    return this.playing
  }

  async decodeAudio(url: string): Promise<DecodedAudio> {
    const audioBuffer = await ToneAudioBuffer.load(url)
    const channels: Float32Array[] = []
    for (let channel = 0; channel < audioBuffer.numberOfChannels; channel++) {
      channels.push(audioBuffer.getChannelData(channel))
    }
    return { channels, sampleRate: audioBuffer.sampleRate, duration: audioBuffer.duration }
  }

  onEnded(callback: () => void): () => void {
    this.endedCallback = callback
    return () => {
      if (this.endedCallback === callback) this.endedCallback = null
    }
  }

  setLoopRegion(start: number, end: number): void {
    this.loopStart = start
    this.loopEnd = end
    if (this.playing) {
      this.endPosition = end
      this.scheduleEnd()
    }
  }

  clearLoopRegion(): void {
    const wasLooping = this.loopEnd > this.loopStart
    this.loopStart = 0
    this.loopEnd = 0
    if (this.playing && wasLooping) {
      this.endPosition = this.fullEndPosition
      this.scheduleEnd()
    }
  }

  dispose(): void {
    this.pause()
    for (const entry of this.tracks.values()) {
      entry.player.dispose()
      entry.gain.dispose()
    }
    this.tracks.clear()
    this.master.dispose()
  }

  private scheduleAll(position: number): void {
    const now = getTransport().seconds
    const positionDelta = position - (now + this.transportOffset)
    for (const entry of this.tracks.values()) {
      entry.player.stop()
      const plan = getTrackPlaybackPlan(position, entry.bounds)
      if (!plan.audible) continue
      entry.player.start(
        entry.player.now() + plan.startDelay + positionDelta,
        plan.bufferOffset,
        Number.isFinite(plan.duration) ? plan.duration : undefined,
      )
    }
  }

  private scheduleEnd(): void {
    if (this.endStopId !== null) getTransport().clear(this.endStopId)
    const transportTime = this.endPosition - this.transportOffset
    this.endStopId = getTransport().scheduleOnce(
      () => this.onTransportEnd(),
      Math.max(0, transportTime) + 0.05,
    )
  }

  private onTransportEnd(): void {
    if (!this.playing) return
    const position = this.getPosition()
    if (position < this.endPosition - 0.1) return

    if (this.loopEnd > this.loopStart) {
      this.transportOffset = this.loopStart - getTransport().seconds
      this.scheduleAll(this.loopStart)
      this.scheduleEnd()
      getTransport().start()
      return
    }

    this.position = this.endPosition
    this.playing = false
    getTransport().pause()
    this.stopPlayers()
    this.endedCallback?.()
  }

  private stopPlayers(): void {
    for (const entry of this.tracks.values()) entry.player.stop()
  }

  private soloCount(): number {
    let count = 0
    for (const entry of this.tracks.values()) if (entry.solo) count++
    return count
  }

  private isAudible(entry: EngineTrack): boolean {
    const hasSolo = this.soloCount() > 0
    return hasSolo ? entry.solo && !entry.muted : !entry.muted
  }

  private applyAudibility(): void {
    for (const entry of this.tracks.values()) {
      const targetVolume = this.isAudible(entry) ? perceptualToLinear(entry.volume) : 0
      entry.gain.gain.rampTo(targetVolume, 0.02)
    }
  }
}
