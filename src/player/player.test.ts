import { describe, expect, it, vi } from 'vitest'
import type { Track } from '../core/track'
import type { AudioEngine, DecodedAudio } from '../engine/audioEngine'
import { RalkoPlayer } from './player'

class FakeEngine implements AudioEngine {
  trackIds = new Set<string>()
  byId = new Map<string, Track>()
  masterVolume = 1
  position = 0
  playing = false
  playCalls: Array<{ position: number; endPosition: number }> = []
  pauseCount = 0
  seekCalls: number[] = []
  updated: Track[] = []
  endedCallback: (() => void) | null = null
  loopRegionCalls: Array<{ start: number; end: number } | null> = []

  addTrack(track: Track): Promise<number> {
    this.trackIds.add(track.id)
    this.byId.set(track.id, track)
    return Promise.resolve(100)
  }

  removeTrack(trackId: string): void {
    this.trackIds.delete(trackId)
    this.byId.delete(trackId)
  }

  updateTrack(track: Track): void {
    this.byId.set(track.id, track)
    this.updated.push(track)
  }

  updateMasterVolume(volume: number): void {
    this.masterVolume = volume
  }

  play(position: number, endPosition: number): Promise<void> {
    this.position = position
    this.playing = true
    this.playCalls.push({ position, endPosition })
    return Promise.resolve()
  }

  pause(): void {
    this.playing = false
    this.pauseCount++
  }

  stop(): void {
    this.playing = false
    this.position = 0
  }

  seek(position: number): void {
    this.position = position
    this.seekCalls.push(position)
  }

  getPosition(): number {
    return this.position
  }

  getPlaying(): boolean {
    return this.playing
  }

  decodeAudio(): Promise<DecodedAudio> {
    return Promise.resolve({ channels: [new Float32Array(8)], sampleRate: 44100, duration: 8 })
  }

  onEnded(callback: () => void): () => void {
    this.endedCallback = callback
    return () => {
      if (this.endedCallback === callback) this.endedCallback = null
    }
  }

  setLoopRegion(start: number, end: number): void {
    this.loopRegionCalls.push({ start, end })
  }

  clearLoopRegion(): void {
    this.loopRegionCalls.push(null)
  }

  dispose(): void {
    this.playing = false
  }
}

function createPlayer(): { player: RalkoPlayer; engine: FakeEngine } {
  const engine = new FakeEngine()
  const player = new RalkoPlayer({ engine })
  return { player, engine }
}

async function addDefaultTrack(player: RalkoPlayer): Promise<Track> {
  return player.addTrack({ url: 'a.mp3', name: 'A' })
}

describe('RalkoPlayer', () => {
  it('adds a track to the model and the engine', async () => {
    const { player, engine } = createPlayer()
    const track = await addDefaultTrack(player)

    expect(track.id).toBe('track-1')
    expect(track.duration).toBe(100)
    expect(player.getTracks()).toHaveLength(1)
    expect(engine.trackIds.has(track.id)).toBe(true)
    expect(engine.byId.get(track.id)?.duration).toBe(100)
  })

  it('rolls back a track whose audio fails to load', async () => {
    const engine = new FakeEngine()
    engine.addTrack = () => Promise.reject(new Error('network down'))
    const player = new RalkoPlayer({ engine })
    const errorListener = vi.fn()
    player.on('error', errorListener)

    await expect(player.addTrack({ url: 'broken.mp3' })).rejects.toThrow('network down')
    expect(player.getTracks()).toHaveLength(0)
    expect(errorListener).toHaveBeenCalledWith(expect.objectContaining({ message: 'network down' }))
  })

  it('reports state changes on play and pause', async () => {
    const { player, engine } = createPlayer()
    await addDefaultTrack(player)
    const states: string[] = []
    player.on('state', (state) => states.push(state))

    await player.play()
    expect(states).toEqual(['playing'])
    expect(engine.playing).toBe(true)
    expect(engine.playCalls).toEqual([{ position: 0, endPosition: 100 }])

    player.pause()
    expect(states).toEqual(['playing', 'paused'])
    expect(engine.playing).toBe(false)
    expect(player.getState()).toBe('paused')
    expect(player.getPosition()).toBe(0)
  })

  it('ignores play while already playing', async () => {
    const { player, engine } = createPlayer()
    await addDefaultTrack(player)
    await player.play()
    await player.play()
    expect(engine.playCalls).toHaveLength(1)
  })

  it('refuses to play an empty composition', async () => {
    const { player } = createPlayer()
    await expect(player.play()).rejects.toThrow(/empty composition/)
  })

  it('seeks and clamps to the composition bounds', async () => {
    const { player, engine } = createPlayer()
    await addDefaultTrack(player)

    player.seek(42)
    expect(engine.position).toBe(42)

    player.seek(999)
    expect(engine.position).toBe(100)

    player.seek(-5)
    expect(engine.position).toBe(0)
  })

  it('resumes from the paused position', async () => {
    const { player, engine } = createPlayer()
    await addDefaultTrack(player)
    player.seek(30)
    await player.play()
    expect(engine.playCalls.at(-1)?.position).toBe(30)
  })

  it('pauses the player when the engine reaches the end', async () => {
    const { player, engine } = createPlayer()
    await addDefaultTrack(player)
    const positions: number[] = []
    player.on('position', (position) => positions.push(position))
    await player.play()
    engine.endedCallback?.()

    expect(player.getState()).toBe('paused')
    expect(positions).toContain(100)
  })

  it('stop resets the transport', async () => {
    const { player, engine } = createPlayer()
    await addDefaultTrack(player)
    await player.play()
    player.stop()
    expect(player.getState()).toBe('idle')
    expect(engine.position).toBe(0)
    expect(engine.playing).toBe(false)
  })

  it('propagates volume, mute and solo to the engine', async () => {
    const { player, engine } = createPlayer()
    const track = await addDefaultTrack(player)

    player.setMasterVolume(0.5)
    expect(engine.masterVolume).toBe(0.5)

    player.setTrackVolume(track.id, 0.25)
    player.setTrackMuted(track.id, true)
    player.setTrackSolo(track.id, true)

    const synced = engine.byId.get(track.id)
    expect(synced?.volume).toBe(0.25)
    expect(synced?.muted).toBe(true)
    expect(synced?.solo).toBe(true)
  })

  it('clamps volume to [0, 1]', async () => {
    const { player, engine } = createPlayer()
    const track = await addDefaultTrack(player)
    player.setTrackVolume(track.id, 4)
    expect(engine.byId.get(track.id)?.volume).toBe(1)
    player.setMasterVolume(-1)
    expect(engine.masterVolume).toBe(0)
  })

  it('propagates offsets and playable bounds', async () => {
    const { player, engine } = createPlayer()
    const track = await addDefaultTrack(player)

    player.setTrackOffset(track.id, -2)
    player.setTrackPlayableStart(track.id, 1.5)
    player.setTrackPlayableEnd(track.id, 12)

    const updated = engine.updated.at(-1)
    expect(updated?.offset).toBe(-2)
    expect(updated?.playableStart).toBe(1.5)
    expect(updated?.playableEnd).toBe(12)
    expect(player.getTrack(track.id)?.audibleStart).toBe(-0.5)
    expect(player.getTrack(track.id)?.audibleEnd).toBe(10)
  })

  it('rejects invalid playable bounds', async () => {
    const { player } = createPlayer()
    const track = await addDefaultTrack(player)

    expect(() => player.setTrackPlayableStart(track.id, -1)).toThrow(RangeError)
    player.setTrackPlayableStart(track.id, 5)
    player.setTrackPlayableEnd(track.id, 12)
    expect(() => player.setTrackPlayableEnd(track.id, 5)).toThrow(RangeError)
    expect(() => player.setTrackPlayableStart(track.id, 12)).toThrow(RangeError)
    expect(player.getTrack(track.id)?.playableStart).toBe(5)
    expect(player.getTrack(track.id)?.playableEnd).toBe(12)
  })

  it('resets playableEnd to the full audio with null', async () => {
    const { player } = createPlayer()
    const track = await addDefaultTrack(player)
    player.setTrackPlayableEnd(track.id, 50)
    player.setTrackPlayableEnd(track.id, null)
    expect(player.getTrack(track.id)?.playableEnd).toBeNull()
    expect(player.getTrack(track.id)?.audibleEnd).toBe(100)
  })

  it('removes a track from model and engine', async () => {
    const { player, engine } = createPlayer()
    const track = await addDefaultTrack(player)
    expect(player.removeTrack(track.id)).toBe(true)
    expect(player.removeTrack(track.id)).toBe(false)
    expect(player.getTracks()).toHaveLength(0)
    expect(engine.trackIds.size).toBe(0)
  })

  it('emits a track event when a track is removed', async () => {
    const { player } = createPlayer()
    const track = await addDefaultTrack(player)
    const trackListener = vi.fn()
    player.on('track', trackListener)

    player.removeTrack(track.id)

    expect(trackListener).toHaveBeenCalledWith({ id: track.id })
  })

  it('refuses to play after all tracks are removed', async () => {
    const { player } = createPlayer()
    const track = await addDefaultTrack(player)
    player.removeTrack(track.id)
    await expect(player.play()).rejects.toThrow(/empty composition/)
  })

  it('exposes waveform decoding for a known track only', async () => {
    const { player } = createPlayer()
    const track = await addDefaultTrack(player)
    await expect(player.getWaveformData(track.id)).resolves.toMatchObject({ duration: 8 })
    await expect(player.getWaveformData('nope')).rejects.toThrow(/Unknown track/)
  })

  it('emits track and position events', async () => {
    const { player } = createPlayer()
    const trackListener = vi.fn()
    const positionListener = vi.fn()
    player.on('track', trackListener)
    player.on('position', positionListener)

    const track = await addDefaultTrack(player)
    player.seek(10)

    expect(trackListener).toHaveBeenCalledWith({ id: track.id })
    expect(positionListener).toHaveBeenCalledWith(10)
  })

  it('sets and clears a loop region', async () => {
    const { player, engine } = createPlayer()
    await addDefaultTrack(player)
    const listener = vi.fn()
    player.on('loopRegion', listener)

    player.setLoopRegion(10, 50)
    expect(player.getLoopRegion()).toEqual({ start: 10, end: 50 })
    expect(listener).toHaveBeenCalledWith({ start: 10, end: 50 })
    expect(engine.loopRegionCalls).toEqual([{ start: 10, end: 50 }])

    player.clearLoopRegion()
    expect(player.getLoopRegion()).toBeNull()
    expect(listener).toHaveBeenCalledWith(null)
    expect(engine.loopRegionCalls).toEqual([{ start: 10, end: 50 }, null])
  })

  it('clamps loop region to composition bounds', async () => {
    const { player } = createPlayer()
    await addDefaultTrack(player)

    player.setLoopRegion(-10, 200)
    expect(player.getLoopRegion()).toEqual({ start: 0, end: 100 })

    player.setLoopRegion(80, 50)
    expect(player.getLoopRegion()).toEqual({ start: 0, end: 100 })
  })

  it('ignores loop region smaller than minimum duration', async () => {
    const { player, engine } = createPlayer()
    await addDefaultTrack(player)

    player.setLoopRegion(10, 10.05)
    expect(player.getLoopRegion()).toBeNull()
    expect(engine.loopRegionCalls).toEqual([])
  })

  it('passes loop end position to the engine when playing with a loop', async () => {
    const { player, engine } = createPlayer()
    await addDefaultTrack(player)
    player.setLoopRegion(10, 50)

    await player.play()
    expect(engine.playCalls.at(-1)).toEqual({ position: 0, endPosition: 50 })
  })

  it('delegates loop region to the engine', async () => {
    const { player, engine } = createPlayer()
    await addDefaultTrack(player)

    player.setLoopRegion(10, 50)
    expect(engine.loopRegionCalls).toEqual([{ start: 10, end: 50 }])

    player.clearLoopRegion()
    expect(engine.loopRegionCalls).toEqual([{ start: 10, end: 50 }, null])
  })

  it('clearing loop region emits event only once', async () => {
    const { player } = createPlayer()
    await addDefaultTrack(player)
    const listener = vi.fn()
    player.on('loopRegion', listener)

    player.setLoopRegion(10, 50)
    listener.mockClear()
    player.clearLoopRegion()
    player.clearLoopRegion()
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('clamps seek to loop region bounds when loop is active', async () => {
    const { player, engine } = createPlayer()
    await addDefaultTrack(player)
    player.setLoopRegion(10, 50)

    player.seek(0)
    expect(engine.position).toBe(10)

    player.seek(100)
    expect(engine.position).toBe(50)

    player.seek(30)
    expect(engine.position).toBe(30)
  })

  it('seeks normally when no loop region is set', async () => {
    const { player, engine } = createPlayer()
    await addDefaultTrack(player)

    player.seek(42)
    expect(engine.position).toBe(42)

    player.seek(0)
    expect(engine.position).toBe(0)
  })
})
