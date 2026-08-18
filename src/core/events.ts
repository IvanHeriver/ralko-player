export type Listener<Payload> = (payload: Payload) => void

/** Minimal, framework-independent typed event emitter. */
export class Emitter<EventMap extends object> {
  private readonly listeners = new Map<keyof EventMap, Set<(payload: unknown) => void>>()

  /** Subscribes to an event. Returns an unsubscribe function. */
  on<K extends keyof EventMap>(event: K, listener: Listener<EventMap[K]>): () => void {
    let set = this.listeners.get(event)
    if (!set) {
      set = new Set()
      this.listeners.set(event, set)
    }
    set.add(listener as (payload: unknown) => void)
    return () => this.off(event, listener)
  }

  off<K extends keyof EventMap>(event: K, listener: Listener<EventMap[K]>): void {
    this.listeners.get(event)?.delete(listener as (payload: unknown) => void)
  }

  emit<K extends keyof EventMap>(event: K, payload: EventMap[K]): void {
    for (const listener of this.listeners.get(event) ?? []) {
      listener(payload)
    }
  }

  clear(): void {
    this.listeners.clear()
  }
}
