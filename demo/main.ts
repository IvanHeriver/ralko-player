import './style.css'
import { RalkoPlayerUI } from '../src'
import bassUrl from '../demo_data/Naci En Alamo - Basse.mp3?url'
import hauteUrl from '../demo_data/Naci En Alamo - Haute.mp3?url'
import leadUrl from '../demo_data/Naci En Alamo - Lead.mp3?url'

const root = document.querySelector<HTMLElement>('#app')
if (!root) throw new Error('#app element not found')

await RalkoPlayerUI.create(root, {
  tracks: [
    { name: 'Lead', url: leadUrl, color: '#22d3ee', playedColor: '#a5f3fc' },
    { name: 'Haute (high)', url: hauteUrl, color: '#a3e635', playedColor: '#d9f99d' },
    { name: 'Basse (bass)', url: bassUrl, color: '#c084fc', playedColor: '#e9d5ff' },
  ],
  rotateHint: true,
})
