import { describe, expect, it, vi } from 'vitest'
import { Emitter } from './events'

interface Events {
  state: 'playing' | 'paused'
  position: number
}

describe('Emitter', () => {
  it('notifies subscribers with the payload', () => {
    const emitter = new Emitter<Events>()
    const listener = vi.fn()
    emitter.on('state', listener)
    emitter.emit('state', 'playing')
    expect(listener).toHaveBeenCalledWith('playing')
  })

  it('supports multiple listeners per event', () => {
    const emitter = new Emitter<Events>()
    const first = vi.fn()
    const second = vi.fn()
    emitter.on('position', first)
    emitter.on('position', second)
    emitter.emit('position', 42)
    expect(first).toHaveBeenCalledWith(42)
    expect(second).toHaveBeenCalledWith(42)
  })

  it('unsubscribes via the returned function', () => {
    const emitter = new Emitter<Events>()
    const listener = vi.fn()
    const off = emitter.on('state', listener)
    off()
    emitter.emit('state', 'paused')
    expect(listener).not.toHaveBeenCalled()
  })

  it('supports explicit off', () => {
    const emitter = new Emitter<Events>()
    const listener = vi.fn()
    emitter.on('state', listener)
    emitter.off('state', listener)
    emitter.emit('state', 'paused')
    expect(listener).not.toHaveBeenCalled()
  })

  it('clears all listeners', () => {
    const emitter = new Emitter<Events>()
    const listener = vi.fn()
    emitter.on('state', listener)
    emitter.clear()
    emitter.emit('state', 'playing')
    expect(listener).not.toHaveBeenCalled()
  })

  it('does nothing when emitting an event nobody listens to', () => {
    const emitter = new Emitter<Events>()
    expect(() => emitter.emit('position', 1)).not.toThrow()
  })
})
