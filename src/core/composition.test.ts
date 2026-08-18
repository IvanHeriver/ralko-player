import { describe, expect, it } from 'vitest'
import { Composition } from './composition'

describe('Composition', () => {
  it('adds a track with defaults', () => {
    const composition = new Composition()
    const track = composition.addTrack({ url: 'a.mp3' })

    expect(track.id).toBe('track-1')
    expect(track.name).toBe('a.mp3')
    expect(track.offset).toBe(0)
    expect(track.playableStart).toBe(0)
    expect(track.playableEnd).toBeNull()
    expect(track.volume).toBe(1)
    expect(track.muted).toBe(false)
    expect(track.solo).toBe(false)
    expect(track.duration).toBeNull()
    expect(composition.size).toBe(1)
    expect(composition.getTracks()).toHaveLength(1)
  })

  it('keeps explicit options and assigns the next free auto id', () => {
    const composition = new Composition()
    const first = composition.addTrack({ url: 'a.mp3', id: 'drums', offset: 1, volume: 0.5 })
    const second = composition.addTrack({ url: 'b.mp3' })

    expect(first.id).toBe('drums')
    expect(first.offset).toBe(1)
    expect(first.volume).toBe(0.5)
    expect(second.id).toBe('track-1')
  })

  it('rejects duplicate ids', () => {
    const composition = new Composition()
    composition.addTrack({ url: 'a.mp3', id: 'x' })
    expect(() => composition.addTrack({ url: 'b.mp3', id: 'x' })).toThrow(/already exists/)
  })

  it('removes tracks and preserves order of the rest', () => {
    const composition = new Composition()
    composition.addTrack({ url: 'a.mp3', id: 'a' })
    composition.addTrack({ url: 'b.mp3', id: 'b' })
    composition.addTrack({ url: 'c.mp3', id: 'c' })

    expect(composition.removeTrack('b')).toBe(true)
    expect(composition.removeTrack('missing')).toBe(false)
    expect(composition.getTracks().map((t) => t.id)).toEqual(['a', 'c'])
    expect(composition.getTrack('b')).toBeUndefined()
  })

  it('updates tracks immutably', () => {
    const composition = new Composition()
    const original = composition.addTrack({ url: 'a.mp3', id: 'a' })

    const updated = composition.updateTrack('a', { offset: 2, solo: true })

    expect(original.offset).toBe(0)
    expect(original.solo).toBe(false)
    expect(updated.offset).toBe(2)
    expect(updated.solo).toBe(true)
    expect(composition.getTrack('a')?.offset).toBe(2)
  })

  it('throws when updating or setting duration for an unknown track', () => {
    const composition = new Composition()
    expect(() => composition.updateTrack('nope', { offset: 1 })).toThrow(/Unknown track/)
    expect(() => composition.setTrackDuration('nope', 5)).toThrow(/Unknown track/)
  })

  it('computes duration as the end of the last audible track', () => {
    const composition = new Composition()
    composition.addTrack({ url: 'a.mp3', id: 'a', playableStart: 0, playableEnd: 10 })
    composition.addTrack({ url: 'b.mp3', id: 'b', offset: 2, playableStart: 1, playableEnd: 9 })
    expect(composition.duration).toBe(11)
  })

  it('treats unknown playableEnd as the decoded duration', () => {
    const composition = new Composition()
    composition.addTrack({ url: 'a.mp3', id: 'a', playableStart: 2 })
    expect(composition.duration).toBe(2)
    composition.setTrackDuration('a', 86)
    expect(composition.duration).toBe(86)
    composition.updateTrack('a', { offset: -1 })
    expect(composition.duration).toBe(85)
  })

  it('is empty when no tracks exist', () => {
    expect(new Composition().duration).toBe(0)
    expect(new Composition().getTracks()).toEqual([])
  })
})
