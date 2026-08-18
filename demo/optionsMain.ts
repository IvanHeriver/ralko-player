import './style.css'
import { RalkoPlayerUI } from '../src'
import bassUrl from '../demo_data/Naci En Alamo - Basse.mp3?url'
import leadUrl from '../demo_data/Naci En Alamo - Lead.mp3?url'

const root = document.querySelector<HTMLElement>('#app')
if (!root) throw new Error('#app element not found')

await RalkoPlayerUI.create(root, {
  tracks: [
    { name: 'Lead', url: leadUrl },
    { name: 'Basse (bass)', url: bassUrl },
  ],
  addTracks: false,
  masterVolumeControl: false,
  trackControls: false,
  waveformHeight: 96,
  palette: ['#22d3ee', '#c084fc'],
})
