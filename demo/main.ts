import './style.css'
import { RalkoPlayer } from '../src'
import { DemoApp } from './ui'
import type { DemoDef } from './ui'
import bassUrl from '../demo_data/Naci En Alamo - Basse.mp3?url'
import hauteUrl from '../demo_data/Naci En Alamo - Haute.mp3?url'
import leadUrl from '../demo_data/Naci En Alamo - Lead.mp3?url'

const tracks: DemoDef[] = [
  {
    options: { name: 'Lead', url: leadUrl },
    color: { base: '#22d3ee', played: '#a5f3fc' },
  },
  {
    options: { name: 'Haute (high)', url: hauteUrl },
    color: { base: '#a3e635', played: '#d9f99d' },
  },
  {
    options: { name: 'Basse (bass)', url: bassUrl },
    color: { base: '#c084fc', played: '#e9d5ff' },
  },
]

const root = document.querySelector<HTMLElement>('#app')
if (!root) throw new Error('#app element not found')

const player = await RalkoPlayer.create()
const app = new DemoApp(root, player)
await app.load(tracks)
