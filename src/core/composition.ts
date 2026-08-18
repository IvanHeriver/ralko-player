import { Track } from './track'
import type { TrackValues } from './track'
import type { TrackOptions } from './types'

/**
 * Pure timeline model: an ordered, immutable-track collection.
 * Independently unit tested and free of any UI or audio-engine concerns.
 */
export class Composition {
  private readonly tracks = new Map<string, Track>()
  private readonly order: string[] = []
  private counter = 0

  get size(): number {
    return this.tracks.size
  }

  /**
   * Total duration of the composition in seconds (end of the last audible
   * track). Tracks whose audio end is not yet known only contribute their
   * `audibleStart`.
   */
  get duration(): number {
    let max = 0
    for (const id of this.order) {
      const track = this.tracks.get(id)
      if (!track) continue
      const end = track.playableEnd ?? track.duration
      const value = end === null ? track.audibleStart : track.offset + end
      if (value > max) max = value
    }
    return max
  }

  addTrack(options: TrackOptions): Track {
    const id = options.id ?? `track-${++this.counter}`
    if (this.tracks.has(id)) throw new Error(`A track with id "${id}" already exists`)
    const track = Track.fromOptions({ ...options, id })
    this.tracks.set(id, track)
    this.order.push(id)
    return track
  }

  removeTrack(id: string): boolean {
    if (!this.tracks.delete(id)) return false
    const index = this.order.indexOf(id)
    if (index !== -1) this.order.splice(index, 1)
    return true
  }

  getTrack(id: string): Track | undefined {
    return this.tracks.get(id)
  }

  getTracks(): Track[] {
    const tracks: Track[] = []
    for (const id of this.order) {
      const track = this.tracks.get(id)
      if (track) tracks.push(track)
    }
    return tracks
  }

  updateTrack(id: string, patch: Partial<Omit<TrackValues, 'id'>>): Track {
    const track = this.tracks.get(id)
    if (!track) throw new Error(`Unknown track "${id}"`)
    const updated = track.with(patch)
    this.tracks.set(id, updated)
    return updated
  }

  setTrackDuration(id: string, seconds: number): Track {
    return this.updateTrack(id, { duration: seconds })
  }
}
