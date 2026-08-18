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
  header: HTMLElement
  editButton: HTMLButtonElement
  params: HTMLElement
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
  edit: svg(
    '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  ),
  add: svg('<path d="M12 5v14M5 12h14"/>'),
  close: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
  rotate: svg(
    '<rect x="4" y="2" width="12" height="20" rx="2"/><line x1="10" y1="18" x2="12" y2="18"/><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
  ),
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

function iconButton(className: string, label: string, icon: string): HTMLButtonElement {
  const button = el('button', `icon-btn ${className}`)
  button.type = 'button'
  button.setAttribute('aria-label', label)
  button.innerHTML = icon
  return button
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
  private readonly rotateHint: HTMLElement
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
    this.playButton = iconButton('play-btn', 'Play', ICONS.play)
    this.playButton.disabled = true
    this.masterVolume = rangeInput('master-volume', '1')
    this.masterVolume.id = 'master-volume'
    this.masterVolume.setAttribute('aria-label', 'Master volume')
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
    this.addButton = iconButton('btn-add', 'Add tracks', ICONS.add)
    this.addButton.disabled = true
    this.addButton.addEventListener('click', () => this.fileInput.click())
    this.ruler = el('div', 'ruler')
    this.rulerPlayhead = el('div', 'ruler-playhead')
    this.trackList = el('div', 'tracks')
    this.rotateHint = this.buildRotateHint()

    this.ruler.setAttribute('role', 'slider')
    this.ruler.setAttribute('aria-label', 'Timeline (click to seek)')
    this.ruler.append(this.rulerPlayhead)
    this.ruler.addEventListener('click', (event) => this.onRulerClick(event))

    this.buildHeader()

    this.root.append(this.header, this.ruler, this.trackList, this.rotateHint)
  }

  async load(defs: DemoDef[]): Promise<void> {
    await Promise.all(defs.map((def) => this.loadTrack(def)))
    this.ready = true
    this.render(this.player.getPosition())
    this.startLoop()
  }

  private buildHeader(): void {
    this.playButton.type = 'button'
    this.playButton.addEventListener('click', () => this.onPlayClick())

    const masterBox = el('label', 'master-volume')
    this.masterVolume.addEventListener('input', () => {
      const value = Number(this.masterVolume.value)
      this.player.setMasterVolume(value)
      this.masterValue.textContent = `${Math.round(value * 100)}%`
    })
    masterBox.append(el('span', 'label', 'Master'), this.masterVolume, this.masterValue)

    this.header.append(this.playButton, this.timeDisplay, masterBox, this.addButton, this.fileInput)
  }

  private buildRotateHint(): HTMLElement {
    const hint = el('div', 'rotate-hint')
    const iconWrap = el('span', 'rotate-hint-icon')
    iconWrap.innerHTML = ICONS.rotate
    const close = iconButton('rotate-hint-close', 'Dismiss', ICONS.close)
    close.addEventListener('click', () => hint.remove())
    hint.append(
      iconWrap,
      el('span', 'rotate-hint-text', 'Turn your phone sideways for a better experience'),
      close,
    )
    return hint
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
    view.editButton.disabled = false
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
    const color =
      ADD_PALETTE[this.colorIndex++ % ADD_PALETTE.length] ??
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

    const name = el('span', 'track-name', def.options.name ?? 'Track')
    const durationLabel = el('span', 'track-duration', '…')
    const editButton = iconButton('btn-edit', 'Edit fields', ICONS.edit)
    editButton.disabled = true
    editButton.setAttribute('aria-expanded', 'false')
    const header = el('div', 'track-header')
    header.append(name, durationLabel, editButton)

    const offsetInput = numberInput('offset', '0', '0.1')
    offsetInput.disabled = true
    const startInput = numberInput('start', '0', '0.1')
    startInput.disabled = true
    const endInput = numberInput('end', '', '0.1', 'auto')
    endInput.disabled = true
    const params = el('div', 'track-params')
    params.append(
      param('Offset (s)', offsetInput),
      param('Playable start (s)', startInput),
      param('Playable end (s)', endInput),
    )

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
    volumeInput.setAttribute('aria-label', 'Track volume')
    const volumeLabel = el('span', 'value', '100%')
    const volBox = el('label', 'vol')
    volBox.append(el('span', 'vol-title', 'Vol'), volumeInput, volumeLabel)

    const muteButton = iconButton('btn-mute', 'Mute', ICONS.speaker)
    muteButton.disabled = true
    muteButton.setAttribute('aria-pressed', 'false')
    const soloButton = iconButton('btn-solo', 'Solo', ICONS.solo)
    soloButton.disabled = true
    soloButton.setAttribute('aria-pressed', 'false')
    const removeButton = iconButton('btn-remove', `Remove ${def.options.name ?? 'track'}`, ICONS.remove)
    removeButton.disabled = true
    removeButton.addEventListener('click', () => this.onRemoveTrack(view))
    controls.append(volBox, muteButton, soloButton, removeButton)

    row.append(header, params, wrap, controls)

    const view: TrackView = {
      def,
      track: null,
      peaks: null,
      color: def.color,
      row,
      header,
      editButton,
      params,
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
    editButton.addEventListener('click', () => {
      const open = row.classList.toggle('editing')
      editButton.setAttribute('aria-expanded', String(open))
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
    view.muteButton.innerHTML = track.muted ? ICONS.muted : ICONS.speaker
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
    const playing = state === 'playing'
    this.playButton.innerHTML = playing ? ICONS.pause : ICONS.play
    this.playButton.setAttribute('aria-label', playing ? 'Pause' : 'Play')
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