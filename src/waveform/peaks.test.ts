import { describe, expect, it } from 'vitest'
import { computePeaks } from './peaks'

function sine(length: number, frequency = 1 / 50, amplitude = 1): Float32Array {
  const data = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    data[i] = Math.sin(i * frequency * Math.PI * 2) * amplitude
  }
  return data
}

describe('computePeaks', () => {
  it('returns empty peaks for no data', () => {
    const peaks = computePeaks([], 100)
    expect(peaks.length).toBe(0)
    expect(peaks.min.length).toBe(0)
    expect(peaks.max.length).toBe(0)
  })

  it('throws on invalid bucket counts', () => {
    expect(() => computePeaks([new Float32Array(10)], 0)).toThrow(RangeError)
    expect(() => computePeaks([new Float32Array(10)], -5)).toThrow(RangeError)
    expect(() => computePeaks([new Float32Array(10)], 2.5)).toThrow(RangeError)
  })

  it('produces the requested number of buckets', () => {
    const peaks = computePeaks([sine(4000)], 100)
    expect(peaks.length).toBe(100)
    expect(peaks.min).toHaveLength(100)
    expect(peaks.max).toHaveLength(100)
  })

  it('captures min and max of a constant signal', () => {
    const data = new Float32Array(1000).fill(0.5)
    const peaks = computePeaks([data], 100)
    for (let i = 0; i < peaks.length; i++) {
      expect(peaks.min[i]).toBe(0.5)
      expect(peaks.max[i]).toBe(0.5)
    }
  })
  it('captures the amplitude of a sine wave', () => {
    const peaks = computePeaks([sine(4000)], 100)
    let lowest = Infinity
    let highest = -Infinity
    for (let i = 0; i < peaks.length; i++) {
      lowest = Math.min(lowest, peaks.min[i] as number)
      highest = Math.max(highest, peaks.max[i] as number)
    }
    expect(lowest).toBeLessThan(-0.9)
    expect(highest).toBeGreaterThan(0.9)
    expect(lowest).toBeGreaterThan(-1.001)
    expect(highest).toBeLessThan(1.001)
  })

  it('combines channels, keeping the extremes', () => {
    const quiet = new Float32Array(200).fill(0.1)
    const loud = new Float32Array(200).fill(0.9)
    const peaks = computePeaks([quiet, loud], 10)
    for (let i = 0; i < peaks.length; i++) {
      expect(peaks.min[i]).toBeCloseTo(0.1, 6)
      expect(peaks.max[i]).toBeCloseTo(0.9, 6)
    }
  })

  it('never produces more buckets than samples', () => {
    const peaks = computePeaks([sine(10)], 100)
    expect(peaks.length).toBe(10)
  })

  it('handles silence as zero', () => {
    const peaks = computePeaks([new Float32Array(100)], 10)
    for (let i = 0; i < peaks.length; i++) {
      expect(peaks.min[i]).toBe(0)
      expect(peaks.max[i]).toBe(0)
    }
  })
})
