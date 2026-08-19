# RalkoPlayer

Framework-independent multi-track audio player with waveform visualization,
powered by [Tone.js](https://tonejs.github.io/) for sample-accurate scheduling.

RalkoPlayer exposes its own public API — you never interact with Tone.js
directly. The core (timeline model, scheduling math, waveform peaks) is pure
TypeScript, fully unit tested, with no DOM or audio dependencies.

## Features

- Multiple stacked audio tracks on one synchronized timeline
- Waveform visualization per track (click-to-seek)
- Synchronized play / pause / seek via the Tone.js transport
- Master volume and per-track volume
- Mute / solo per track
- Per-track `offset` (positive or negative), `playableStart` and `playableEnd`
- Framework-independent: vanilla TS, works with any UI stack

> Not yet implemented by design: exporting, audio mixing, editing.

## Installation

```bash
npm install ralko-player tone
```

Tone.js is a peer dependency (v14.7+).

## Quick start

```ts
import { RalkoPlayer } from 'ralko-player'

const player = await RalkoPlayer.create({ masterVolume: 0.8 })

await player.addTrack({ name: 'Drums', url: '/audio/drums.mp3' })
await player.addTrack({
  name: 'Vocal',
  url: '/audio/vocal.mp3',
  offset: -0.5, // starts half a second before the timeline begins
  playableStart: 2, // skip the first two seconds of the file
  playableEnd: 90, // stop at 90 seconds
  volume: 0.7,
})

player.on('state', (state) => console.log(state)) // 'idle' | 'playing' | 'paused'
await player.play()
player.setTrackSolo('track-1', true) // id of the first added track
player.seek(30)
```

## Drop-in UI (RalkoPlayerUI)

Want the demo look with one call? `RalkoPlayerUI` renders a compact player
(transport bar, one slim waveform row per track with mute / solo / volume and
add/remove files) and manages its own `RalkoPlayer`. All rows share one
horizontal timeline scale (the row width is the composition end), so shorter
tracks leave empty space after them; click anywhere on a row to seek. Styles
are bundled and auto-injected; restyle via the `--rkp-*` CSS variables on the
mount element.

```ts
import { RalkoPlayerUI } from 'ralko-player'

const ui = await RalkoPlayerUI.create(document.querySelector('#player')!, {
  tracks: [
    { name: 'Lead', url: '/audio/lead.mp3', color: '#22d3ee' },
    { name: 'Basse (bass)', url: '/audio/basse.mp3' }, // palette-assigned color
  ],
  addTracks: true,
  masterVolume: 0.8,
})

ui.player.setTrackMuted('track-1', true) // advanced use: underlying RalkoPlayer
ui.dispose()
```

Every option is optional: `tracks`, `addTracks`, `masterVolumeControl`,
`trackControls`, `waveformHeight`, `palette`, `rotateHint`, `engine`,
`masterVolume`.

## Time model

Every track has, in seconds:

- `offset` — composition time at which the audio starts. Positive = starts
  after time 0; negative = the audio is already playing at time 0.
- `playableStart` / `playableEnd` — audible window _inside the audio file_.
  `playableEnd: null` (default) plays to the end of the audio.

A track is audible while `compositionTime` is inside
`[offset + playableStart, offset + playableEnd]`.

## API overview

- **Tracks** — `addTrack(options)`, `removeTrack(id)`, `getTrack(id)`, `getTracks()`
- **Transport** — `play()`, `pause()`, `togglePlay()`, `stop()`, `seek(t)`, `getPosition()`, `getState()`, `duration`
- **Per-track** — `setTrackVolume(id, v)`, `setTrackMuted(id, b)`, `setTrackSolo(id, b)`, `setTrackOffset(id, s)`, `setTrackPlayableStart(id, s)`, `setTrackPlayableEnd(id, s | null)`
- **Master** — `setMasterVolume(v)`
- **Waveform** — `getWaveformData(id)` → raw channels, then `computePeaks(...)` + `renderWaveform(ctx, ...)`
- **Events** — `on(event, listener)` / `off(...)` — `state`, `position`, `track`, `error`
- **UI** — `RalkoPlayerUI.create(mount, options)`

### Events

- `state` — `'idle' | 'playing' | 'paused'`
- `position` — emitted on seek, pause and end-of-composition
- `track` — `{ id }` when a track is added, removed or updated
- `error` — `{ id?, message }`

### Waveform visualization

```ts
const { channels, sampleRate } = await player.getWaveformData('track-1')
const peaks = computePeaks(channels, 1000)
renderWaveform(ctx, peaks, width, height, { color: '#38bdf8' })
renderPlayhead(ctx, x, height)
```

### Custom audio engine

Inject your own audio backend (e.g. for tests):

```ts
const player = new RalkoPlayer({ engine: new MyAudioEngine() })
```

## Demo

```bash
npm install
npm run dev        # http://localhost:5173
```

The demo loads three synchronized stems, draws their waveforms, and lets you
mute / solo, adjust volumes, and click a waveform to seek.
