import { expect, test } from '@playwright/test'

function makeShortWav(durationSeconds = 10, sampleRate = 8000): Buffer {
  const sampleCount = Math.floor(durationSeconds * sampleRate)
  const dataSize = sampleCount * 2
  const buffer = Buffer.alloc(44 + dataSize)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + dataSize, 4)
  buffer.write('WAVE', 8)
  buffer.write('fmt ', 12)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(1, 22)
  buffer.writeUInt32LE(sampleRate, 24)
  buffer.writeUInt32LE(sampleRate * 2, 28)
  buffer.writeUInt16LE(2, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataSize, 40)
  for (let i = 0; i < sampleCount; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 8000)
    buffer.writeInt16LE(sample, 44 + i * 2)
  }
  return buffer
}

test('debug short track painting', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 15_000 })

  const messages: string[] = []
  page.on('console', (msg) => {
    messages.push(`${msg.type()}: ${msg.text()}`)
  })
  await page.evaluate(() => {
    const hist: Array<{ n: number; o: number; w: number; t: number; alpha: number[] }> = []
    ;(window as unknown as { __hist: typeof hist }).__hist = hist
    window.setInterval(() => {
      const rows = document.querySelectorAll('.rkp-track-row')
      const canvas = rows[rows.length - 1]?.querySelector('canvas') as HTMLCanvasElement | undefined
      hist.push({ n: rows.length, o: -1, w: canvas?.width ?? 0, t: performance.now(), alpha: [] })
      if (canvas) {
        const ctx = canvas.getContext('2d')
        if (ctx) {
          const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data
          let o = 0
          for (let x = 0; x < canvas.width; x++) {
            if ((d[x * 4 + 3] as number) > 128) o += canvas.height
          }
          hist[hist.length - 1] = {
            n: rows.length,
            o,
            w: canvas.width,
            t: performance.now(),
            alpha: [d[3] as number, d[503] as number, d[2503] as number, d[10003] as number],
          }
        }
      }
    }, 40)
  })

  await page
    .locator('.rkp-add-track-input')
    .setInputFiles([{ name: 'short.wav', mimeType: 'audio/wav', buffer: makeShortWav(10) }])
  await expect(page.locator('.rkp-track-row')).toHaveCount(4)
  await expect(page.locator('.rkp-track-row').last().locator('canvas')).toHaveClass(/ready/, {
    timeout: 15_000,
  })
  await page.waitForTimeout(2000)

  const hist = await page.evaluate(() => (window as unknown as { __hist: unknown[] }).__hist)
  const rows = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('.rkp-track-row')).map((row) => {
      const canvas = row.querySelector('canvas') as HTMLCanvasElement
      const ctx = canvas?.getContext('2d')
      if (!ctx) return { label: (row.textContent ?? '').trim().slice(0, 20), data: null }
      const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      let o = 0
      for (let x = 0; x < canvas.width; x++) {
        if ((d[x * 4 + 3] as number) > 128) o += canvas.height
      }
      return { label: (row.textContent ?? '').trim().slice(0, 20), w: canvas.width, o }
    })
  })
  console.log('FINAL', JSON.stringify(rows))
  const sources = await page.evaluate(async () => {
    const renderer = await (await fetch('/src/waveform/renderer.ts')).text()
    const playerUI = await (await fetch('/src/ui/playerUI.ts')).text()
    return {
      rendererHasWf: renderer.includes('RKP WF'),
      playerUIHasAligned: playerUI.includes('RKP ALIGNED'),
      rendererHasRegion: renderer.includes('regionLength'),
      rendererLen: renderer.length,
    }
  })
  console.log('SOURCES', JSON.stringify(sources))
  console.log('RKP-MSGS', JSON.stringify(messages))
  console.log('HIST', JSON.stringify(hist))
})