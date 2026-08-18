import type { Peaks, RalkoPlayer, Track, TrackOptions } from '../src'
import { computePeaks, renderPlayhead, renderWaveform } from '../src'

export interface DemoColor {
  base: string
  played: string
}

export interface DemoDef {
  options: TrackOptions
  color: DemoColor
}

interface TrackView {
  def: DemoDef
  track: Track | null
  peaks: Peaks | null
  color: DemoColor
  row: HTMLElement
  wrap: HTMLElement
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  offsetInput: HTMLInputElement
  startInput: HTMLInputElement
  endInput: HTMLInputElement
  volumeInput: HTMLInputElement
  volumeLabel: HTMLElement
  muteButton: HTMLButtonElement
  soloButton: HTMLButtonElement
  removeButton: HTMLButtonElement
  durationLabel: HTMLElement
  loadingLabel: HTMLElement
  observer: ResizeObserver | null
}

const ADD_PALETTE: DemoColor[] = [
  { base: '#f472b6', played: '#fbcfe8' },
  { base: '#facc15', played: '#fef08a' },
  { base: '#60a5fa', played: '#bfdbfe' },
  { base: '#fb923c', played: '#fed7aa' },
  { base: '#34d399', played: '#a7f3d0' },
]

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

function param(labelText: string, input: HTMLElement): HTMLElement {
  const box = el('label', 'param')
  box.append(el('span', 'param-label', labelText), input)
  return box
}

function numberInput(
  name: string,
  value: string,
  step: string,
  placeholder?: string,
): HTMLInputElement {
  const input = el('input')
  input.type = 'number'
  input.name = name
  input.value = value
  input.step = step
  if (placeholder !== undefined) input.placeholder = placeholder
  return input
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

export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  return `${minutes}:${String(rest).padStart(2, '0')}`
}

/**
 * Small vanilla-TS demo UI built on the public RalkoPlayer API only.
 */
export class DemoApp {
  private readonly views: TrackView[] = []
  private readonly header: HTMLElement
  private readonly timeDisplay: HTMLElement
  private readonly playButton: HTMLButtonElement
  private readonly masterVolume: HTMLInputElement
  private readonly masterValue: HTMLElement
  private readonly ruler: HTMLElement
  private readonly rulerPlayhead: HTMLElement
  private readonly trackList: HTMLElement
  private readonly addButton: HTMLButtonElement
  private readonly fileInput: HTMLInputElement
  private ready = false
  private lastKey = -1
  private colorIndex = 0

  constructor(
    private readonly root: HTMLElement,
    private readonly player: RalkoPlayer,
  ) {
    this.root.className = 'app'
    this.header = el('header', 'app-header')
    this.timeDisplay = el('span', 'time')
    this.timeDisplay.id = 'time-display'
    this.playButton = el('button', 'play-btn', 'Play')
    this.masterVolume = rangeInput('master-volume', '1')
    this.masterVolume.id = 'master-volume'
    this.masterValue = el('span', 'value', '100%')

    this.fileInput = el('input')
    this.fileInput.type = 'file'
    this.fileInput.accept = 'audio/*,.aiff,.aif'
    this.fileInput.multiple = true
    this.fileInput.hidden = true
    this.fileInput.id = 'add-track-input'
    this.fileInput.addEventListener('change', () => {
      this.addTrackFromFiles(this.fileInput.files)
      this.fileInput.value = ''
    })
    this.addButton = el('button', 'add-btn', 'Add tracks…')
    this.addButton.type = 'button'
    this.addButton.disabled = true
    this.addButton.addEventListener('click', () => this.fileInput.click())
    this.ruler = el('div', 'ruler')
    this.rulerPlayhead = el('div', 'ruler-playhead')
    this.trackList = el('div', 'tracks')

    this.ruler.setAttribute('role', 'slider')
    this.ruler.setAttribute('aria-label', 'Timeline (click to seek)')
    this.ruler.append(this.rulerPlayhead)
    this.ruler.addEventListener('click', (event) => this.onRulerClick(event))

    this.buildHeader()

    this.root.append(
      this.header,
      el(
        'p',
        'hint',
        'Click the ruler or any waveform to seek. Offset / playable start / playable end are live-editable. Add or remove tracks anytime.',
      ),
      this.ruler,
      this.trackList,
    )
  }

  async load(defs: DemoDef[]): Promise<void> {
    await Promise.all(defs.map((def) => this.loadTrack(def)))
    this.ready = true
    this.render(this.player.getPosition())
    this.startLoop()
  }

  private buildHeader(): void {
    const title = el('h1', 'title', 'RalkoPlayer')
    title.append(el('span', 'subtitle', 'multi-track demo'))

    this.playButton.type = 'button'
    this.playButton.disabled = true
    this.playButton.addEventListener('click', () => this.onPlayClick())

    const masterBox = el('label', 'master-volume')
    this.masterVolume.addEventListener('input', () => {
      const value = Number(this.masterVolume.value)
      this.player.setMasterVolume(value)
      this.masterValue.textContent = `${Math.round(value * 100)}%`
    })
    masterBox.append(el('span', 'label', 'Master'), this.masterVolume, this.masterValue)

    this.header.append(
      title,
      this.playButton,
      this.timeDisplay,
      masterBox,
      this.addButton,
      this.fileInput,
    )
  }

  private async loadTrack(def: DemoDef): Promise<void> {
    const view = this.createTrackView(def)
    this.views.push(view)
    await this.finalizeTrackView(view)
  }

  private async finalizeTrackView(view: TrackView): Promise<void> {
    const track = await this.player.addTrack(view.def.options)
    view.track = track
    view.durationLabel.textContent = formatTime(track.duration ?? 0)
    view.offsetInput.disabled = false
    view.startInput.disabled = false
    view.endInput.disabled = false
    view.volumeInput.disabled = false
    view.muteButton.disabled = false
    view.soloButton.disabled = false
    view.removeButton.disabled = false
    const decoded = await this.player.getWaveformData(track.id)
    view.peaks = computePeaks(decoded.channels, Math.max(256, Math.ceil(decoded.duration * 40)))
    view.loadingLabel.remove()
    view.canvas.classList.add('ready')
    this.attachCanvasSizing(view)
  }

  private addTrackFromFiles(files: FileList | null): void {
    if (!files) return
    for (const file of Array.from(files)) void this.addTrackFromFile(file)
  }

  private async addTrackFromFile(file: File): Promise<void> {
    const color = ADD_PALETTE[this.colorIndex++ % ADD_PALETTE.length] ??
      ADD_PALETTE[0] ?? { base: '#f472b6', played: '#fbcfe8' }
    const name = file.name.replace(/\.[^.]+$/, '') || file.name
    const view = this.createTrackView({
      options: { name, url: URL.createObjectURL(file) },
      color,
    })
    this.views.push(view)
    try {
      await this.finalizeTrackView(view)
      this.render(this.player.getPosition())
    } catch (error) {
      this.disposeView(view)
      URL.revokeObjectURL(view.def.options.url)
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

  private createTrackView(def: DemoDef): TrackView {
    const row = el('div', 'track-row')

    const meta = el('div', 'track-meta')
    meta.append(el('div', 'track-name', def.options.name ?? 'Track'))

    const offsetInput = numberInput('offset', '0', '0.1')
    offsetInput.disabled = true
    const startInput = numberInput('start', '0', '0.1')
    startInput.disabled = true
    const endInput = numberInput('end', '', '0.1', 'auto')
    endInput.disabled = true
    const durationLabel = el('span', 'param-value', '…')
    const params = el('div', 'track-params')
    params.append(
      param('Offset (s)', offsetInput),
      param('Playable start (s)', startInput),
      param('Playable end (s)', endInput),
      param('Duration', durationLabel),
    )
    meta.append(params)

    const canvas = el('canvas', 'waveform')
    canvas.setAttribute('aria-label', `Waveform for ${def.options.name ?? 'track'}`)
    const wrap = el('div', 'waveform-wrap')
    const loadingLabel = el('div', 'loading', 'Loading audio…')
    wrap.append(canvas, loadingLabel)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2D canvas context is not supported')

    const controls = el('div', 'track-controls')
    const volumeInput = rangeInput('volume', '1')
    volumeInput.disabled = true
    const volumeLabel = el('span', 'value', '100%')
    const volBox = el('label', 'vol')
    volBox.append(el('span', 'vol-title', 'Vol'), volumeInput, volumeLabel)

    const muteButton = el('button', 'btn-mute', 'Mute')
    muteButton.type = 'button'
    muteButton.disabled = true
    muteButton.setAttribute('aria-pressed', 'false')
    const soloButton = el('button', 'btn-solo', 'Solo')
    soloButton.type = 'button'
    soloButton.disabled = true
    soloButton.setAttribute('aria-pressed', 'false')
    const removeButton = el('button', 'btn-remove', 'Remove')
    removeButton.type = 'button'
    removeButton.disabled = true
    removeButton.setAttribute('aria-label', `Remove ${def.options.name ?? 'track'}`)
    removeButton.addEventListener('click', () => this.onRemoveTrack(view))
    controls.append(volBox, muteButton, soloButton, removeButton)

    row.append(meta, wrap, controls)

    const view: TrackView = {
      def,
      track: null,
      peaks: null,
      color: def.color,
      row,
      wrap,
      canvas,
      ctx,
      offsetInput,
      startInput,
      endInput,
      volumeInput,
      volumeLabel,
      muteButton,
      soloButton,
      removeButton,
      durationLabel,
      loadingLabel,
      observer: null,
    }

    offsetInput.addEventListener('change', () => this.applyParams(view))
    startInput.addEventListener('change', () => this.applyParams(view))
    endInput.addEventListener('change', () => this.applyParams(view))
    volumeInput.addEventListener('input', () => {
      if (!view.track) return
      const value = Number(volumeInput.value)
      this.player.setTrackVolume(view.track.id, value)
      volumeLabel.textContent = `${Math.round(value * 100)}%`
    })
    muteButton.addEventListener('click', () => {
      const id = view.track?.id
      if (!id) return
      const current = this.player.getTrack(id)
      if (!current) return
      this.player.setTrackMuted(id, !current.muted)
      this.syncView(view)
      this.refreshButtons(view)
    })
    soloButton.addEventListener('click', () => {
      const id = view.track?.id
      if (!id) return
      const current = this.player.getTrack(id)
      if (!current) return
      this.player.setTrackSolo(id, !current.solo)
      this.syncView(view)
      this.refreshButtons(view)
    })
    canvas.addEventListener('click', (event) => this.onWaveformClick(view, event))

    this.trackList.append(row)
    return view
  }

  private onPlayClick(): void {
    if (!this.ready) return
    if (this.player.getState() === 'playing') this.player.pause()
    else void this.player.play()
  }

  private onRulerClick(event: MouseEvent): void {
    if (!this.ready) return
    const rect = this.ruler.getBoundingClientRect()
    const fraction = clamp01((event.clientX - rect.left) / rect.width)
    this.player.seek(fraction * this.player.duration)
  }

  private onWaveformClick(view: TrackView, event: MouseEvent): void {
    const track = view.track
    if (!track) return
    const rect = view.canvas.getBoundingClientRect()
    const fraction = clamp01((event.clientX - rect.left) / rect.width)
    const span = Math.max(0, track.audibleEnd - track.audibleStart)
    this.player.seek(track.audibleStart + fraction * span)
  }

  private applyParams(view: TrackView): void {
    this.syncView(view)
    const track = view.track
    if (!track) return
    const offset = Number(view.offsetInput.value)
    const start = Number(view.startInput.value)
    const endRaw = view.endInput.value.trim()
    const end = endRaw === '' ? null : Number(endRaw)
    if (
      !Number.isFinite(offset) ||
      !Number.isFinite(start) ||
      (end !== null && !Number.isFinite(end))
    ) {
      this.refreshInputs(view)
      return
    }
    try {
      if (track.offset !== offset) this.player.setTrackOffset(track.id, offset)
      if (track.playableStart !== start) this.player.setTrackPlayableStart(track.id, start)
      if (track.playableEnd !== end) this.player.setTrackPlayableEnd(track.id, end)
    } catch {
      this.refreshInputs(view)
    }
    this.render(this.player.getPosition())
  }

  private refreshInputs(view: TrackView): void {
    const track = view.track
    if (!track) return
    view.offsetInput.value = String(track.offset)
    view.startInput.value = String(track.playableStart)
    view.endInput.value = track.playableEnd === null ? '' : String(track.playableEnd)
  }

  private refreshButtons(view: TrackView): void {
    const track = view.track
    if (!track) return
    view.muteButton.classList.toggle('active', track.muted)
    view.muteButton.setAttribute('aria-pressed', String(track.muted))
    view.soloButton.classList.toggle('active', track.solo)
    view.soloButton.setAttribute('aria-pressed', String(track.solo))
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
    this.playButton.textContent = state === 'playing' ? 'Pause' : 'Play'
    this.playButton.disabled = !this.ready || this.player.getTracks().length === 0
    this.addButton.disabled = !this.ready
    const duration = this.player.duration
    const percent = duration > 0 ? clamp01(position / duration) * 100 : 0
    this.rulerPlayhead.style.left = `${percent}%`
    for (const view of this.views) {
      this.syncView(view)
      this.drawTrack(view, position)
      this.refreshButtons(view)
    }
  }

  private syncView(view: TrackView): void {
    const id = view.track?.id
    if (!id) return
    const fresh = this.player.getTrack(id)
    if (fresh) view.track = fresh
  }

  private drawTrack(view: TrackView, position: number): void {
    const { track, peaks } = view
    if (!track || !peaks) return
    const width = view.canvas.width
    const height = view.canvas.height
    if (width <= 0 || height <= 0) return

    const start = track.audibleStart
    const end = track.audibleEnd
    const span = end - start
    const usableSpan = Number.isFinite(span) && span > 0
    const progress = usableSpan ? (position - start) / span : 0
    renderWaveform(view.ctx, peaks, width, height, {
      color: view.color.base,
      playedColor: view.color.played,
      progress,
    })
    const inside = usableSpan ? position >= start && position <= end : position >= start
    if (usableSpan && inside) {
      renderPlayhead(view.ctx, ((position - start) / span) * width, height, {
        color: '#ffffff',
        width: Math.max(1, Math.round(width / 300)),
      })
    }
    const audibleNow = inside && this.player.getState() === 'playing'
    view.row.classList.toggle('active', audibleNow)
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
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}
