import { describe, expect, it } from 'vitest'
import { Track } from './track'
import type { TrackOptions } from './types'
import {
  audioToCompositionTime,
  compositionToAudioTime,
  getTrackPlaybackPlan,
  getTrackStateAt,
} from './scheduling'

function makeTrack(
  overrides: Partial<TrackOptions> & Partial<{ duration: number | null }> = {},
): Track {
  const { duration, ...options } = overrides
  const track = Track.fromOptions({ url: 'a.mp3', id: 't', ...options })
  return duration === undefined ? track : track.with({ duration })
}

describe('time conversion', () => {
  it('converts between composition time and audio time with offsets', () => {
    const track = makeTrack({ offset: 2 })
    expect(compositionToAudioTime(5, track)).toBe(3)
    expect(audioToCompositionTime(3, track)).toBe(5)
  })

  it('converts with negative offsets', () => {
    const track = makeTrack({ offset: -3 })
    expect(compositionToAudioTime(0, track)).toBe(3)
    expect(audioToCompositionTime(3, track)).toBe(0)
  })

  it('round-trips', () => {
    const track = makeTrack({ offset: -1.5 })
    for (const t of [-4, -1, 0, 3.25, 100]) {
      expect(audioToCompositionTime(compositionToAudioTime(t, track), track)).toBeCloseTo(t)
    }
  })
})

describe('getTrackStateAt', () => {
  it('reports playing inside the audible window', () => {
    const track = makeTrack({ playableStart: 0, playableEnd: 10 })
    const state = getTrackStateAt(5, track)
    expect(state.phase).toBe('playing')
    expect(state.audible).toBe(true)
    expect(state.audioTime).toBe(5)
  })

  it('reports before with positive offset', () => {
    const track = makeTrack({ offset: 2, playableStart: 0, playableEnd: 10 })
    const state = getTrackStateAt(1, track)
    expect(state.phase).toBe('before')
    expect(state.audible).toBe(false)
    expect(state.audioTime).toBe(-1)
  })

  it('is audible from the very start with a negative offset', () => {
    const track = makeTrack({ offset: -3, playableStart: 0, playableEnd: 10 })
    expect(getTrackStateAt(0, track)).toMatchObject({
      phase: 'playing',
      audible: true,
      audioTime: 3,
    })
    expect(getTrackStateAt(-2, track)).toMatchObject({
      phase: 'playing',
      audible: true,
      audioTime: 1,
    })
  })

  it('respects playableStart for negative offsets', () => {
    const track = makeTrack({ offset: -3, playableStart: 1, playableEnd: 10 })
    expect(getTrackStateAt(-2.5, track)).toMatchObject({
      phase: 'before',
      audible: false,
      audioTime: 0.5,
    })
    expect(getTrackStateAt(-2, track)).toMatchObject({
      phase: 'playing',
      audible: true,
      audioTime: 1,
    })
  })

  it('reports after past the audible end', () => {
    const track = makeTrack({ offset: -3, playableStart: 1, playableEnd: 10 })
    expect(getTrackStateAt(7, track)).toMatchObject({
      phase: 'after',
      audible: false,
      audioTime: 10,
    })
    expect(getTrackStateAt(8, track)).toMatchObject({ phase: 'after', audible: false })
  })

  it('treats the boundary as after (end is exclusive)', () => {
    const track = makeTrack({ playableStart: 0, playableEnd: 10 })
    expect(getTrackStateAt(10, track).phase).toBe('after')
    expect(getTrackStateAt(0, track).phase).toBe('playing')
  })
})

describe('getTrackPlaybackPlan', () => {
  it('plans an immediate start mid-track', () => {
    const track = makeTrack({ playableStart: 0, playableEnd: 10 })
    const plan = getTrackPlaybackPlan(3, track)
    expect(plan).toEqual({
      audible: true,
      phase: 'playing',
      startDelay: 0,
      bufferOffset: 3,
      duration: 7,
    })
  })

  it('delays starts for positive offsets', () => {
    const track = makeTrack({ offset: 4, playableStart: 2, playableEnd: 9 })
    const plan = getTrackPlaybackPlan(1, track)
    expect(plan).toEqual({
      audible: true,
      phase: 'before',
      startDelay: 5,
      bufferOffset: 2,
      duration: 7,
    })
  })

  it('starts immediately for negative offsets', () => {
    const track = makeTrack({ offset: -3, playableStart: 0, playableEnd: 10 })
    const plan = getTrackPlaybackPlan(0, track)
    expect(plan).toEqual({
      audible: true,
      phase: 'playing',
      startDelay: 0,
      bufferOffset: 3,
      duration: 7,
    })
  })

  it('delays to playableStart when starting before it with a negative offset', () => {
    const track = makeTrack({ offset: -3, playableStart: 1, playableEnd: 10 })
    const plan = getTrackPlaybackPlan(-2.5, track)
    expect(plan).toEqual({
      audible: true,
      phase: 'before',
      startDelay: 0.5,
      bufferOffset: 1,
      duration: 9,
    })
  })

  it('uses infinite duration when the end of the audio is unknown', () => {
    const track = makeTrack({ playableStart: 0 })
    const plan = getTrackPlaybackPlan(2, track)
    expect(plan.audible).toBe(true)
    expect(plan.duration).toBe(Infinity)
    expect(plan.bufferOffset).toBe(2)
  })

  it('uses the decoded duration as the end when playableEnd is null', () => {
    const track = makeTrack({ playableStart: 0, duration: 86 })
    expect(getTrackPlaybackPlan(0, track).duration).toBe(86)
    expect(getTrackPlaybackPlan(80, track).duration).toBe(6)
    expect(getTrackPlaybackPlan(86, track).audible).toBe(false)
  })

  it('produces no plan after the audible end', () => {
    const track = makeTrack({ playableStart: 0, playableEnd: 10 })
    const plan = getTrackPlaybackPlan(10.5, track)
    expect(plan.audible).toBe(false)
    expect(plan.phase).toBe('after')
    expect(plan.duration).toBe(0)
  })
})
