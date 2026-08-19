# AGENTS.md — RalkoPlayer orientation for AI agents

Read this first. It explains what the project is, how it is structured, the key
implementation decisions, and the conventions you must follow when working here.

## Purpose

RalkoPlayer is a **framework-independent, multi-track audio player library**
for the browser (currently v0.1.0, unpublished/private). It loads multiple
audio files as tracks aligned on one synchronized timeline, with per-track
waveform visualization. Sample-accurate scheduling is delegated to
[Tone.js](https://tonejs.github.io/) (>= 14.7, peer dependency) — but Tone.js
is **never exposed to consumers**; all interplay happens behind the
`AudioEngine` interface.

A companion demo app (`demo/`, vanilla TS) exercises the public API.

## Repository layout

```
src/
  index.ts                # public entry point — the ONLY public surface
  core/                   # pure timeline model, no DOM, no audio libs
    types.ts              # TrackOptions, PlaybackState
    track.ts              # Track (immutable value object)
    composition.ts        # Composition (ordered track collection, timeline model)
    scheduling.ts         # pure position→playback-plan mapping
    events.ts             # Emitter (minimal typed event emitter)
  engine/                 # audio backends
    audioEngine.ts        # AudioEngine interface + DecodedAudio (the contract)
    toneEngine.ts         # ToneAudioEngine — Tone.js lives only here
  waveform/               # visualization, decoupled from playback
    peaks.ts              # computePeaks (PCM → min/max buckets, pure)
    renderer.ts           # renderWaveform, renderPlayhead (canvas 2D)
  player/
    player.ts             # RalkoPlayer facade: API, state machine, events
  ui/                      # drop-in DOM widget (RalkoPlayerUI) on the public API
    playerUI.ts           # RalkoPlayerUI: transports, waveform rows (compact)
    style.css             # widget stylesheet, ?inline-imported, auto-injected
demo/                     # vanilla TS demo app (no framework)
demo_data/                # 3 synchronized stems of one song — DO NOT MODIFY
e2e/                      # Playwright browser tests against the demo pages
```

## Architecture

Three layers, dependencies point inward:

```
┌──────────────────────────────────────────────────────────┐
│ RalkoPlayer (src/player/player.ts) — facade: public API, │
│ state machine, typed events; owns Composition + engine   │
├──────────────────────────┬───────────────────────────────┤
│ core/ (pure, unit-tested)│ engine/ — AudioEngine (IFace) │
│ · Composition            │ · ToneAudioEngine (the only   │
│ · Track (immutable)      │   file that imports 'tone')   │
│ · scheduling math        │ waveform/ — decode →          │
│ · Emitter                │ computePeaks → canvas render  │
├──────────────────────────┴───────────────────────────────┤
│ ui/ — RalkoPlayerUI: drop-in widget built ONLY on the    │
│ public API; bundled CSS auto-injected (--rkp-* variables)│
├──────────────────────────────────────────────────────────┤
│ demo/ — built on the widget; also the Playwright surface │
└──────────────────────────────────────────────────────────┘
```

- **`core/` has zero dependencies** on DOM, audio, or Tone. Everything there
  is unit-tested in Node and must stay that way (scheduling, composition, and
  waveform math are the hard parts of this project — keep them pure and
  deterministic).
- **`engine/audioEngine.ts`** defines the `AudioEngine` contract
  (`addTrack`, `updateTrack`, `play(position, endPosition)`, `pause`, `stop`,
  `seek`, `getPosition`, `getPlaying`, `decodeAudio`, `onEnded`, `dispose`).
  Tests use fakes implementing this interface — never a real engine.
- **`player/player.ts`** is the class consumers use for state changes. It
  routes every mutation to both `Composition` (the model) and the engine, and
  emits typed events.
- **`ui/playerUI.ts`** wraps the public API into a drop-in widget
  (`RalkoPlayerUI.create(mount, options)`) that owns a `RalkoPlayer`
  (exposed as `ui.player`); no DOM outside `src/ui/`, `demo/`,
  `src/waveform/renderer.ts` (canvas), and the engine layer.

## Key concepts — the time model

All time values are seconds. Per track:

- `offset` — composition time when the audio starts. Positive: future start.
  Negative: the audio is already mid-play when the timeline reaches 0.
- `playableStart` / `playableEnd` — the audible window **inside the audio
  file** (not composition time). `playableEnd: null` → play to end of file.
- Derived audibility window: `audibleStart = offset + playableStart`,
  `audibleEnd = offset + (playableEnd ?? duration)` (Infinity if unknown).

The mapping is implemented in `src/core/scheduling.ts`:

- `compositionToAudioTime` / `audioToCompositionTime` — trivial, offset-aware.
- `getTrackStateAt` — `phase: 'before' | 'playing' | 'after'` + `audible`.
  Boundary is exclusive: at `position === audibleEnd` the phase is `after`.
- `getTrackPlaybackPlan` — one pure function the engine uses to start a track
  from any position: `startDelay` (0 if already audible), `bufferOffset`
  (seconds into the audio buffer), `duration` (Infinity when unknown).

Both are exhaustively unit tested in `src/core/scheduling.test.ts` — change
the time model only through these functions, always keeping them pure.

## Key implementation decisions

1. **Dependency inversion for audio.** Consumers and `RalkoPlayer` only know
   `AudioEngine`. `RalkoPlayer.create()` lazily dynamic-imports
   `ToneAudioEngine` so the Tone.js bundle is only fetched when actually used.
   Tests inject a `FakeEngine` (see `src/player/player.test.ts`).
2. **Tone.js confinement.** `src/engine/toneEngine.ts` is the only file that
   imports `'tone'`. It is external in the lib build (rollup `external`).
3. **One scheduling primitive.** Playback, seek, and mid-play track
   add/update all funnel through `scheduleAll(position)` which stops all
   `Player`s and re-starts them from `getTrackPlaybackPlan`:
   `player.start(now + startDelay + positionDelta, bufferOffset, duration?)`.
4. **Composition time bookkeeping.** Tone's transport runs in its own clock;
   the engine maps it to composition time via
   `transportOffset` (`compositionTime = transport.seconds + transportOffset`),
   recomputed on `play` and `seek`.
5. **Transport end.** The engine schedules a `scheduleOnce` stop slightly
   after `endPosition` and fires `onEnded`; the facade then transitions to
   `paused` and emits `position` = composition duration. End position = end of
   the last audible track (`Composition.duration`, computed conservatively
   when a track's duration is unknown).
6. **Immutable model, explicit sync.** `Track` is immutable (all fields
   `readonly`, updated via `with(patch)`); `Composition` replaces instances.
   Mutations propagate to the engine via `updateTrack` (full-track sync, not
   deltas). Track settings are `syncTrack(id)` in the facade.
7. **Atomic add-track.** If `engine.addTrack` (audio decode/load) fails, the
   facade removes the track from the model, emits `error`, and rethrows.
8. **Mute/solo semantics.** Calculated by `isAudible`: solo overrides mute;
   if any track is soloed, only soloed and non-muted tracks are audible.
9. **Playback state machine.** `'idle' → 'playing' → 'paused'`, guarded in
   `play()`/`pause()`; the facade clamps seek/play positions to `[0, duration]`
   and refuses to play an empty composition.
10. **Waveform pipeline.** `getWaveformData(id)` → raw decoded channels →
    pure `computePeaks(channels, bucketCount)` (min/max buckets, multichannel,
    handles silent chunks) → `renderWaveform` canvas column renderer (supports
    played-progress coloring, DPR scaling is the caller's job).
11. **Widget = public API only.** `src/ui/playerUI.ts` builds `RalkoPlayerUI`
    exclusively on the exported API (player + waveform functions); styles are
    bundled via `style.css?inline` and injected once (`#rkp-styles`), all
    classes are `rkp-`-prefixed and theming happens via `--rkp-*` CSS
    variables on the mount element — no ids (multiple instances per page).
12. **Deliberately out of scope (milestone 1):** export/offline rendering,
    audio mixing/effects, editing (move/trim on timeline). Don't add these
    without explicit direction.

## Testing strategy

- **Unit (Vitest, Node only** — `vitest.config.ts`, `src/**/*.test.ts`): core
  functions and the facade against `FakeEngine`. `npm test`.
- **E2E (Playwright, Chromium)** — `e2e/demo.spec.ts` (default widget page)
  and `e2e/readonly.spec.ts` (readonly mode): boots the demo dev server,
  asserts waveforms paint, play/pause/seek, mute/solo, live-editing of
  offset/bounds, adding/removing files, and readonly constraints.
  Selectors target `rkp-*` classes. Requires `npx playwright install chromium` once.
- **Typechecking** is strict: `noUncheckedIndexedAccess`, `noImplicitReturns`,
  `verbatimModuleSyntax`, `isolatedModules`, `noUnusedLocals/Parameters`.
  `npm run typecheck`.

## Conventions

- **Public API discipline:** `src/index.ts` is the only export surface.
  New public APIs must be exported there; nothing else is reachable by
  consumers. Keep `RalkoPlayer` methods as the single entry for state changes.
- **Style:** Prettier (`.prettierrc.json`), ESLint flat config with
  type-aware rules (`eslint.config.js`). Windows dev environment — line
  endings, paths.
- **JSDoc on public API** (interfaces, methods, exported functions) is
  expected — the codebase does this consistently.
- **No Tone.js outside `src/engine/toneEngine.ts`; no DOM outside `src/ui/`,
  `demo/`, `src/waveform/renderer.ts` (canvas), and the engine layer.**
- **`demo_data/` is a fixed dataset**: three synchronized stems (Lead / Haute /
  Basse) of the same 86 s song. E2E tests depend on their durations
  and synchrony — never modify, re-encode, or reorder them.
- **Errors:** invalid track params throw `RangeError` (validated in the
  `Track` constructor); duplicate ids and unknown ids throw `Error`.

## Commands

| Command                           | What it does                                                                     |
| --------------------------------- | -------------------------------------------------------------------------------- |
| `npm run dev`                     | Demo dev server (port 5173)                                                      |
| `npm run build`                   | `build:lib` (dist/) + `build:demo` (dist/demo/)                                  |
| `npm run build:lib`               | Vite lib build: ESM+CJS bundles + `.d.ts` via `vite-plugin-dts`; `tone` external |
| `npm test`                        | Vitest unit tests (Node)                                                         |
| `npm run test:watch`              | Vitest watch mode                                                                |
| `npm run test:e2e`                | Playwright (Chromium; server auto-started)                                       |
| `npm run typecheck`               | `tsc --noEmit` over src/demo/e2e/configs                                         |
| `npm run lint`                    | ESLint (type-aware)                                                              |
| `npm run format` / `format:check` | Prettier write / verify                                                          |

## Good first entry points

- `src/core/scheduling.ts` + `scheduling.test.ts` — the heart of the time model.
- `src/engine/toneEngine.ts` — how the pure plans are turned into sound
  (`scheduleAll`, `scheduleEnd`, `transportOffset`).
- `src/player/player.ts` — the facade and state machine.
- `src/ui/playerUI.ts` — the drop-in widget: DOM, options, waveform pipeline.
