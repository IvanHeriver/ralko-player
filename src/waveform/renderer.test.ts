import { describe, expect, it, vi } from 'vitest'
import type { Peaks } from './peaks'
import { renderWaveform } from './renderer'

interface FakeCtx {
  fillStyle: string
  clearRect: ReturnType<typeof vi.fn>
  fillRect: (x: number, y: number, w: number, h: number) => void
}

interface Call {
  x: number
  y: number
  w: number
  h: number
  style: string
}

function makeCtx(): { ctx: FakeCtx; calls: Call[] } {
  const calls: Call[] = []
  const ctx: FakeCtx = {
    fillStyle: '',
    clearRect: vi.fn(),
    fillRect: (x, y, w, h) => {
      calls.push({ x, y, w, h, style: ctx.fillStyle })
    },
  }
  return { ctx, calls }
}

function peaks(length: number, maxAt: number[] = []): Peaks {
  const min = new Float32Array(length)
  const max = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    max[i] = maxAt[i] ?? 0.5
    min[i] = -0.5
  }
  return { min, max, length }
}

const asCtx = (ctx: FakeCtx): CanvasRenderingContext2D => ctx as unknown as CanvasRenderingContext2D

describe('renderWaveform', () => {
  it('clears the canvas first', () => {
    const { ctx, calls } = makeCtx()
    renderWaveform(asCtx(ctx), peaks(4), 8, 20, { color: '#aabbcc' })
    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 8, 20)
    expect(calls).toHaveLength(8)
  })

  it('does nothing for empty peaks or zero width', () => {
    const { ctx, calls } = makeCtx()
    renderWaveform(asCtx(ctx), peaks(0), 8, 20, { color: '#aabbcc' })
    renderWaveform(asCtx(ctx), peaks(4), 0, 20, { color: '#aabbcc' })
    expect(calls).toEqual([])
  })

  it('draws one column per pixel in base color by default', () => {
    const { ctx, calls } = makeCtx()
    renderWaveform(asCtx(ctx), peaks(4), 8, 20, { color: '#aabbcc' })
    expect(calls.map((call) => call.x)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect(calls.every((call) => call.style === '#aabbcc')).toBe(true)
  })

  it('colors played columns with playedColor up to progress', () => {
    const { ctx, calls } = makeCtx()
    renderWaveform(asCtx(ctx), peaks(4), 8, 20, {
      color: '#aabbcc',
      playedColor: '#ddeeff',
      progress: 0.5,
    })
    expect(calls.slice(0, 5).every((call) => call.style === '#ddeeff')).toBe(true)
    expect(calls.slice(5).every((call) => call.style === '#aabbcc')).toBe(true)
  })

  it('maps columns to buckets inside the region', () => {
    const maxAt: number[] = []
    for (let i = 0; i < 16; i++) maxAt[i] = (i + 1) / 16
    const { ctx, calls } = makeCtx()
    renderWaveform(asCtx(ctx), peaks(16, maxAt), 8, 20, {
      color: '#aabbcc',
      region: { from: 0.25, to: 0.75 },
    })
    const firstTop = calls[0]?.y as number
    const lastTop = calls[7]?.y as number
    expect(firstTop).toBeCloseTo(10 - (5 / 16) * 9, 3)
    expect(lastTop).toBeCloseTo(10 - (12 / 16) * 9, 3)
  })

  it('draws nothing when the region is empty or reversed', () => {
    const { ctx, calls } = makeCtx()
    renderWaveform(asCtx(ctx), peaks(4), 8, 20, {
      color: '#aabbcc',
      region: { from: 0.5, to: 0.5 },
    })
    renderWaveform(asCtx(ctx), peaks(4), 8, 20, {
      color: '#aabbcc',
      region: { from: 0.75, to: 0.25 },
    })
    expect(calls).toEqual([])
  })
})
