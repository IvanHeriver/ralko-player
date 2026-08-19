import type { Track } from '../core/track'
import type { TrackOptions } from '../core/types'
import type { AudioEngine } from '../engine/audioEngine'
import { RalkoPlayer } from '../player/player'
import { computePeaks } from '../waveform/peaks'
import type { Peaks } from '../waveform/peaks'
import { clamp01, renderPlayhead, renderWaveform } from '../waveform/renderer'
import style from './style.css?inline'

/** A track to load into the widget, with optional waveform colors. */
export interface PlayerUITrackOptions extends TrackOptions {
  /** Waveform color. Auto-assigned from the palette when omitted. */
  color?: string
  /** Color of the already-played part of the waveform. Defaults to a lightened `color`. */
  playedColor?: string
}

/** Configuration for {@link RalkoPlayerUI.create}. All fields optional. */
export interface PlayerUIOptions {
  /** Tracks to load on mount. Omitted: start empty (use the add button). */
  tracks?: PlayerUITrackOptions[]
  /** Show the "add tracks" file button. Default: true. */
  addTracks?: boolean
  /** Show the master volume control. Default: true. */
  masterVolumeControl?: boolean
  /** Show per-track volume, mute, solo and remove controls. Default: true. */
  trackControls?: boolean
  /** Waveform height in CSS pixels. Default: responsive (64px, 48px on small screens). */
  waveformHeight?: number
  /** Palette of base colors assigned in order to tracks without an explicit `color`. */
  palette?: string[]
  /** Show the dismissible "rotate your phone" hint on portrait mobile. Default: false. */
  rotateHint?: boolean
  /** Audio backend. Defaults to the Tone.js engine (created lazily). */
  engine?: AudioEngine
  /** Initial master volume, clamped to [0, 1]. Default: 1. */
  masterVolume?: number
}

interface WidgetColor {
  base: string
  played: string
}

interface TrackView {
  entry: PlayerUITrackOptions
  track: Track | null
  peaks: Peaks | null
  color: WidgetColor
  row: HTMLElement
  header: HTMLElement
  wrap: HTMLElement
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  loadingLabel: HTMLElement
  volumeInput: HTMLInputElement | null
  volumeLabel: HTMLElement | null
  muteButton: HTMLButtonElement | null
  soloButton: HTMLButtonElement | null
  removeButton: HTMLButtonElement | null
  observer: ResizeObserver | null
}

const DEFAULT_PALETTE = ['#f472b6', '#facc15', '#60a5fa', '#fb923c', '#34d399']
const STYLE_ID = 'rkp-styles'

function injectStyles(): void {
  if (document.getElementById(STYLE_ID)) return
  const tag = document.createElement('style')
  tag.id = STYLE_ID
  tag.textContent = style
  document.head.append(tag)
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function svg(paths: string, filled = false): string {
  const attrs = filled
    ? 'fill="currentColor"'
    : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'
  return `<svg viewBox="0 0 24 24" aria-hidden="true" ${attrs}>${paths}</svg>`
}

const ICONS = {
  play: svg('<path d="M8 5v14l11-7z"/>', true),
  pause: svg('<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>', true),
  speaker: svg(
    '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
  ),
  muted: svg(
    '<path d="M11 5 6 9H2v6h4l5 4V5z"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>',
  ),
  solo: svg(
    '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3v5z"/><path d="M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3v5z"/>',
  ),
  remove: svg(
    '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>',
  ),
  add: svg('<path d="M12 5v14M5 12h14"/>'),
  close: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
  rotate: svg(
    '<rect x="4" y="2" width="12" height="20" rx="2"/><line x1="10" y1="18" x2="12" y2="18"/><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
  ),
}

function rangeInput(name: string, value: string): HTMLInputElement {
  const input = el('input')
  input.type = 'range'
  input.name = name
  input.min = '0'
  input.max = '1'
  input.step = '0.01'
  input.value = value
  return input
}

function iconButton(className: string, label: string, icon: string): HTMLButtonElement {
  const button = el('button', `rkp-icon-btn ${className}`)
  button.type = 'button'
  button.setAttribute('aria-label', label)
  button.innerHTML = icon
  return button
}

function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  return `${minutes}:${String(rest).padStart(2, '0')}`
}

/** Lightens a `#rrggbb` color by mixing it toward white. Returns the input unchanged if unparsable. */
function lighten(hex: string, amount = 0.55): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) return hex
  const raw = match[1] as string
  const value = parseInt(raw, 16)
  const mix = (channel: number): number =>
    Math.round(((value >> channel) & 0xff) + (255 - ((value >> channel) & 0xff)) * amount)
  const parts = [mix(16), mix(8), mix(0)]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')
  return `#${parts}`
}

/**
 * Drop-in, framework-independent player UI with the default RalkoPlayer look:
 * transport bar, and one compact waveform row per track (mute/solo, volume,
 * add/remove files). All rows share one horizontal timeline scale (the row
 * width is the composition end), so shorter tracks leave empty space after
 * them; click anywhere on a row to seek across the timeline. No ruler, no
 * per-track duration labels, no offset editing — the rows stay slim.
 *
 * Styles are bundled and auto-injected once; restyle via the `--rkp-*` CSS
 * custom properties on the mount element. Tone.js is never exposed — the
 * widget owns a {@link RalkoPlayer} (accessible as `ui.player` for advanced
 * use) backed by the Tone engine unless an `engine` is injected.
 */
export class RalkoPlayerUI {
  readonly player: RalkoPlayer

  private readonly root: HTMLElement
  private readonly options: PlayerUIOptions
  private readonly views: TrackView[] = []
  private readonly header: HTMLElement
  private readonly timeDisplay: HTMLElement
  private readonly playButton: HTMLButtonElement
  private readonly trackList: HTMLElement
  private readonly addButton: HTMLButtonElement | null
  private readonly fileInput: HTMLInputElement | null
  private readonly rotateHint: HTMLElement | null
  private readonly palette: string[]
  private ready = false
  private lastKey = -1
  private colorIndex = 0
  private rafId = 0

  /**
   * Creates a widget mounted into `mount`, loading the configured tracks.
   * The Tone engine is imported lazily only when no `engine` is injected.
   */
  static async create(mount: HTMLElement, options: PlayerUIOptions = {}): Promise<RalkoPlayerUI> {
    injectStyles()
    const player =
      options.engine !== undefined
        ? new RalkoPlayer({ engine: options.engine, masterVolume: options.masterVolume })
        : await RalkoPlayer.create({ masterVolume: options.masterVolume })
    const ui = new RalkoPlayerUI(player, mount, options)
    await ui.load(options.tracks ?? [])
    return ui
  }

  private constructor(player: RalkoPlayer, mount: HTMLElement, options: PlayerUIOptions) {
    this.player = player
    this.root = mount
    this.options = options
    this.palette = options.palette ?? DEFAULT_PALETTE
    this.root.classList.add('rkp')
    if (options.waveformHeight !== undefined) {
      this.root.style.setProperty('--rkp-waveform-height', `${options.waveformHeight}px`)
    }

    this.timeDisplay = el('span', 'rkp-time')
    this.playButton = iconButton('rkp-play-btn', 'Play', ICONS.play)
    this.playButton.disabled = true
    this.playButton.addEventListener('click', () => this.onPlayClick())
    this.trackList = el('div', 'rkp-tracks')

    this.header = el('div', 'rkp-header')
    this.header.append(this.playButton, this.timeDisplay)
    if (options.masterVolumeControl !== false) this.header.append(this.buildMasterVolume())
    if (options.addTracks !== false) {
      const built = this.buildAddFiles()
      this.addButton = built.button
      this.fileInput = built.input
      this.header.append(this.addButton, this.fileInput)
    } else {
      this.addButton = null
      this.fileInput = null
    }

    this.rotateHint = options.rotateHint === true ? this.buildRotateHint() : null

    this.root.append(this.header, this.trackList)
    if (this.rotateHint) this.root.append(this.rotateHint)
  }

  /** Adds a track row (from a file picker, drop zone, or any other source). */
  async addTrack(entry: PlayerUITrackOptions): Promise<void> {
    await this.loadTrack(entry, this.colorIndex++)
  }

  /** Removes the track row and its audio from the composition. */
  removeTrack(id: string): void {
    const view = this.views.find((candidate) => candidate.track?.id === id)
    if (!view) return
    this.onRemoveTrack(view)
  }

  /** Stops playback, releases the engine and removes the widget DOM. */
  dispose(): void {
    cancelAnimationFrame(this.rafId)
    for (const view of this.views) {
      view.observer?.disconnect()
      const url = view.track?.url ?? view.entry.url
      if (url.startsWith('blob:')) URL.revokeObjectURL(url)
    }
    this.views.length = 0
    this.player.dispose()
    this.root.classList.remove('rkp')
    this.root.style.removeProperty('--rkp-waveform-height')
    for (const node of [this.header, this.trackList, this.rotateHint]) {
      if (node) node.remove()
    }
  }

  private buildMasterVolume(): HTMLElement {
    const input = rangeInput('master-volume', '1')
    input.setAttribute('aria-label', 'Master volume')
    const value = el('span', 'rkp-value', '100%')
    input.addEventListener('input', () => {
      const volume = Number(input.value)
      this.player.setMasterVolume(volume)
      value.textContent = `${Math.round(volume * 100)}%`
    })
    const box = el('label', 'rkp-master-volume')
    box.append(el('span', 'rkp-vol-title', 'Master'), input, value)
    return box
  }

  private buildAddFiles(): { button: HTMLButtonElement; input: HTMLInputElement } {
    const input = el('input')
    input.type = 'file'
    input.accept = 'audio/*,.aiff,.aif'
    input.multiple = true
    input.hidden = true
    input.className = 'rkp-add-track-input'
    input.addEventListener('change', () => {
      if (input.files) for (const file of Array.from(input.files)) void this.addTrackFromFile(file)
      input.value = ''
    })
    const button = iconButton('rkp-btn-add', 'Add tracks', ICONS.add)
    button.disabled = true
    button.addEventListener('click', () => input.click())
    return { button, input }
  }

  private buildRotateHint(): HTMLElement {
    const hint = el('div', 'rkp-rotate-hint')
    const iconWrap = el('span', 'rkp-rotate-hint-icon')
    iconWrap.innerHTML = ICONS.rotate
    const close = iconButton('rkp-rotate-hint-close', 'Dismiss', ICONS.close)
    close.addEventListener('click', () => hint.remove())
    hint.append(
      iconWrap,
      el('span', 'rkp-rotate-hint-text', 'Turn your phone sideways for a better experience'),
      close,
    )
    return hint
  }

  private colorFor(entry: PlayerUITrackOptions, index: number): WidgetColor {
    const base =
      entry.color ?? this.palette[index % this.palette.length] ?? this.palette[0] ?? '#f472b6'
    return { base, played: entry.playedColor ?? lighten(base) }
  }

  private async load(entries: PlayerUITrackOptions[]): Promise<void> {
    await Promise.all(entries.map((entry, index) => this.loadTrack(entry, index)))
    this.ready = true
    this.render(this.player.getPosition())
    this.startLoop()
  }

  private async loadTrack(entry: PlayerUITrackOptions, index: number): Promise<void> {
    const view = this.createTrackView(entry, this.colorFor(entry, index))
    this.views.push(view)
    try {
      await this.finalizeTrackView(view)
    } catch (error) {
      this.disposeView(view)
      console.error(`Failed to add track "${entry.name ?? entry.url}"`, error)
    }
  }

  private async finalizeTrackView(view: TrackView): Promise<void> {
    const track = await this.player.addTrack(view.entry)
    view.track = track
    for (const control of this.enableControls(view)) control.disabled = false
    const decoded = await this.player.getWaveformData(track.id)
    view.peaks = computePeaks(decoded.channels, Math.max(256, Math.ceil(decoded.duration * 40)))
    view.loadingLabel.remove()
    view.canvas.classList.add('ready')
    this.attachCanvasSizing(view)
  }

  private enableControls(view: TrackView): HTMLButtonElement[] {
    const buttons: HTMLButtonElement[] = []
    if (view.volumeInput) view.volumeInput.disabled = false
    if (view.muteButton) buttons.push(view.muteButton)
    if (view.soloButton) buttons.push(view.soloButton)
    if (view.removeButton) buttons.push(view.removeButton)
    return buttons
  }

  private async addTrackFromFile(file: File): Promise<void> {
    const name = file.name.replace(/\.[^.]+$/, '') || file.name
    const entry: PlayerUITrackOptions = { name, url: URL.createObjectURL(file) }
    const view = this.createTrackView(entry, this.colorFor(entry, this.colorIndex++))
    this.views.push(view)
    try {
      await this.finalizeTrackView(view)
      this.render(this.player.getPosition())
    } catch (error) {
      this.disposeView(view)
      URL.revokeObjectURL(entry.url)
      console.error(`Failed to add track "${file.name}"`, error)
    }
  }

  private onRemoveTrack(view: TrackView): void {
    const track = view.track
    if (track) {
      this.player.removeTrack(track.id)
      if (track.url.startsWith('blob:')) URL.revokeObjectURL(track.url)
    }
    this.disposeView(view)
    this.render(this.player.getPosition())
  }

  private disposeView(view: TrackView): void {
    view.observer?.disconnect()
    view.row.remove()
    const index = this.views.indexOf(view)
    if (index >= 0) this.views.splice(index, 1)
  }

  private createTrackView(entry: PlayerUITrackOptions, color: WidgetColor): TrackView {
    const showControls = this.options.trackControls !== false
    const row = el('div', 'rkp-track-row')

    const name = el('span', 'rkp-track-name', entry.name ?? 'Track')
    const header = el('div', 'rkp-track-header')
    header.append(name)

    const canvas = el('canvas', 'rkp-waveform')
    canvas.setAttribute('aria-label', `Waveform for ${entry.name ?? 'track'}`)
    const wrap = el('div', 'rkp-waveform-wrap')
    const loadingLabel = el('div', 'rkp-loading', 'Loading audio…')
    wrap.append(canvas, loadingLabel)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2D canvas context is not supported')

    let volumeInput: HTMLInputElement | null = null
    let volumeLabel: HTMLElement | null = null
    let muteButton: HTMLButtonElement | null = null
    let soloButton: HTMLButtonElement | null = null
    let removeButton: HTMLButtonElement | null = null
    if (showControls) {
      const controls = el('div', 'rkp-track-controls')
      volumeInput = rangeInput('volume', '1')
      volumeInput.disabled = true
      volumeInput.setAttribute('aria-label', 'Track volume')
      volumeLabel = el('span', 'rkp-value', '100%')
      const volBox = el('label', 'rkp-vol')
      volBox.append(el('span', 'rkp-vol-title', 'Vol'), volumeInput, volumeLabel)

      muteButton = iconButton('rkp-btn-mute', 'Mute', ICONS.speaker)
      muteButton.disabled = true
      muteButton.setAttribute('aria-pressed', 'false')
      soloButton = iconButton('rkp-btn-solo', 'Solo', ICONS.solo)
      soloButton.disabled = true
      soloButton.setAttribute('aria-pressed', 'false')
      removeButton = iconButton('rkp-btn-remove', `Remove ${entry.name ?? 'track'}`, ICONS.remove)
      removeButton.disabled = true
      removeButton.addEventListener('click', () => this.onRemoveTrack(view))
      controls.append(volBox, muteButton, soloButton, removeButton)
      header.append(controls)
    }

    row.append(header)
    row.append(wrap)

    const view: TrackView = {
      entry,
      track: null,
      peaks: null,
      color,
      row,
      header,
      wrap,
      canvas,
      ctx,
      loadingLabel,
      volumeInput,
      volumeLabel,
      muteButton,
      soloButton,
      removeButton,
      observer: null,
    }

    if (volumeInput && volumeLabel) {
      volumeInput.addEventListener('input', () => {
        if (!view.track) return
        const value = Number(volumeInput.value)
        this.player.setTrackVolume(view.track.id, value)
        volumeLabel.textContent = `${Math.round(value * 100)}%`
      })
    }
    if (muteButton) {
      muteButton.addEventListener('click', () => {
        const id = view.track?.id
        if (!id) return
        const current = this.player.getTrack(id)
        if (!current) return
        this.player.setTrackMuted(id, !current.muted)
        this.syncView(view)
        this.refreshButtons(view)
      })
    }
    if (soloButton) {
      soloButton.addEventListener('click', () => {
        const id = view.track?.id
        if (!id) return
        const current = this.player.getTrack(id)
        if (!current) return
        this.player.setTrackSolo(id, !current.solo)
        this.syncView(view)
        this.refreshButtons(view)
      })
    }
    canvas.addEventListener('click', (event) => this.onWaveformClick(view, event))

    this.trackList.append(row)
    return view
  }

  private onPlayClick(): void {
    if (!this.ready) return
    if (this.player.getState() === 'playing') this.player.pause()
    else void this.player.play()
  }

  private onWaveformClick(view: TrackView, event: MouseEvent): void {
    const track = view.track
    if (!track) return
    const rect = view.canvas.getBoundingClientRect()
    const fraction = clamp01((event.clientX - rect.left) / rect.width)
    const duration = this.player.duration
    if (Number.isFinite(duration) && duration > 0) {
      this.player.seek(fraction * duration)
      return
    }
    const span = Math.max(0, track.audibleEnd - track.audibleStart)
    this.player.seek(track.audibleStart + fraction * span)
  }

  private refreshButtons(view: TrackView): void {
    const track = view.track
    if (!track) return
    if (view.muteButton) {
      view.muteButton.classList.toggle('active', track.muted)
      view.muteButton.setAttribute('aria-pressed', String(track.muted))
      view.muteButton.innerHTML = track.muted ? ICONS.muted : ICONS.speaker
    }
    if (view.soloButton) {
      view.soloButton.classList.toggle('active', track.solo)
      view.soloButton.setAttribute('aria-pressed', String(track.solo))
    }
  }

  private attachCanvasSizing(view: TrackView): void {
    const resize = (): void => {
      const rect = view.canvas.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const width = Math.max(1, Math.round(rect.width * dpr))
      const height = Math.max(1, Math.round(rect.height * dpr))
      if (view.canvas.width !== width) view.canvas.width = width
      if (view.canvas.height !== height) view.canvas.height = height
      if (view.peaks) this.render(this.player.getPosition())
    }
    resize()
    view.observer = new ResizeObserver(resize)
    view.observer.observe(view.wrap)
  }

  private render(position: number): void {
    this.timeDisplay.textContent = `${formatTime(position)} / ${formatTime(this.player.duration)}`
    const state = this.player.getState()
    const playing = state === 'playing'
    this.playButton.innerHTML = playing ? ICONS.pause : ICONS.play
    this.playButton.setAttribute('aria-label', playing ? 'Pause' : 'Play')
    this.playButton.disabled = !this.ready || this.player.getTracks().length === 0
    if (this.addButton) this.addButton.disabled = !this.ready
    const duration = this.player.duration
    for (const view of this.views) {
      this.syncView(view)
      this.drawTrack(view, position, duration)
      this.refreshButtons(view)
    }
  }

  private syncView(view: TrackView): void {
    const id = view.track?.id
    if (!id) return
    const fresh = this.player.getTrack(id)
    if (fresh) view.track = fresh
  }

  private drawTrack(view: TrackView, position: number, duration: number): void {
    const { track, peaks } = view
    if (!track || !peaks) return
    const width = view.canvas.width
    const height = view.canvas.height
    if (width <= 0 || height <= 0) return
    const ctx = view.ctx
    ctx.clearRect(0, 0, width, height)

    const start = track.audibleStart
    const end = track.audibleEnd
    const span = end - start
    const usableSpan = Number.isFinite(span) && span > 0
    const aligned = Number.isFinite(duration) && duration > 0

    if (!aligned || !usableSpan) {
      const progress = usableSpan ? (position - start) / span : 0
      renderWaveform(ctx, peaks, width, height, {
        color: view.color.base,
        playedColor: view.color.played,
        progress,
      })
      const inside = usableSpan ? position >= start && position <= end : position >= start
      if (usableSpan && inside) {
        renderPlayhead(ctx, ((position - start) / span) * width, height, {
          color: '#ffffff',
          width: Math.max(1, Math.round(width / 300)),
        })
      }
      view.row.classList.toggle('active', inside && this.player.getState() === 'playing')
      return
    }

    const left = Math.max(0, start) / duration
    const right = Math.min(duration, end) / duration
    if (right <= left) return

    const emptyLeft = left * width
    const emptyRight = width - right * width
    if (emptyLeft > 0 || emptyRight > 0) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)'
      if (emptyLeft > 0) ctx.fillRect(0, 0, emptyLeft, height)
      if (emptyRight > 0) ctx.fillRect(right * width, 0, emptyRight, height)
    }

    const visibleStart = left * duration
    const visibleEnd = right * duration
    const trackDuration = track.duration ?? 0
    const from =
      trackDuration > 0 ? clamp01(Math.max(track.playableStart, -track.offset) / trackDuration) : 0
    const to =
      trackDuration > 0
        ? clamp01(
            Math.min(track.playableEnd ?? trackDuration, duration - track.offset) / trackDuration,
          )
        : 1
    ctx.save()
    ctx.translate(emptyLeft, 0)
    renderWaveform(ctx, peaks, right * width - emptyLeft, height, {
      color: view.color.base,
      playedColor: view.color.played,
      progress: (position - visibleStart) / (visibleEnd - visibleStart),
      region: { from, to },
    })
    ctx.restore()

    const inside = position >= visibleStart && position <= visibleEnd
    if (inside) {
      renderPlayhead(ctx, (position / duration) * width, height, {
        color: '#ffffff',
        width: Math.max(1, Math.round(width / 300)),
      })
    }
    view.row.classList.toggle('active', inside && this.player.getState() === 'playing')
  }

  private startLoop(): void {
    const tick = (): void => {
      const position = this.player.getPosition()
      const state = this.player.getState()
      const key = Math.round(position * 1000) + (state === 'playing' ? 1_000_000_000 : 0)
      if (key !== this.lastKey) {
        this.lastKey = key
        this.render(position)
      }
      this.rafId = requestAnimationFrame(tick)
    }
    this.rafId = requestAnimationFrame(tick)
  }
}
