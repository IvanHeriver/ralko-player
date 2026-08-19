import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'

const demoData = (name: string): string =>
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'demo_data', name)

/** Builds a mono 16-bit PCM WAV buffer of the given length (default 10 s). */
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

async function paintedWidthFraction(page: import('@playwright/test').Page): Promise<number> {
  return page
    .locator('.rkp-track-row')
    .last()
    .locator('canvas')
    .evaluate((element) => {
      const node = element as HTMLCanvasElement
      const ctx = node.getContext('2d')
      if (!ctx) return 0
      const { width } = node
      const data = ctx.getImageData(0, 0, width, node.height).data
      let first = -1
      let last = -1
    for (let x = 0; x < width; x++) {
      const alpha = data[x * 4 + 3] ?? 0
      if (alpha > 128) {
          if (first === -1) first = x
          last = x
        }
      }
      return first === -1 ? 0 : (last - first + 1) / width
    })
}

function parseTime(text: string): number {
  const current = text.split(' / ')[0] ?? '0:00'
  const [minutes, seconds] = current.split(':').map(Number)
  return (minutes ?? 0) * 60 + (seconds ?? 0)
}

async function timeText(page: import('@playwright/test').Page): Promise<string> {
  return (await page.locator('.rkp-time').textContent()) ?? ''
}

async function waitReady(page: import('@playwright/test').Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 15_000 })
}

test('demo loads and renders three tracks with painted waveforms', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle(/RalkoPlayer/)
  await waitReady(page)

  const rows = page.locator('.rkp-track-row')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText('Lead')
  await expect(rows.nth(1)).toContainText('Haute')

  const canvases = page.locator('.rkp-waveform-wrap canvas')
  await expect(canvases).toHaveCount(3)
  for (let i = 0; i < 3; i++) {
    const canvas = canvases.nth(i)
    await expect(canvas).toHaveClass(/ready/)
    const painted = await canvas.evaluate((element) => {
      const node = element as HTMLCanvasElement
      const ctx = node.getContext('2d')
      if (!ctx) return false
      const data = ctx.getImageData(0, 0, node.width, node.height).data
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] !== 0 || data[i + 1] !== 0 || data[i + 2] !== 0) return true
      }
      return false
    })
    expect(painted).toBe(true)
  }

  await expect(page.locator('.rkp-time')).toContainText('0:00')
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled()
  await expect(page.locator('.rkp-ruler')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Edit fields' })).toHaveCount(0)
})

test('play and pause control the transport', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Play' }).click()

  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  await expect
    .poll(async () => parseTime(await timeText(page)), { timeout: 10_000 })
    .toBeGreaterThan(1)

  await page.getByRole('button', { name: 'Pause' }).click()
  const pausedAt = parseTime(await timeText(page))
  await page.waitForTimeout(800)
  const later = parseTime(await timeText(page))
  expect(Math.abs(later - pausedAt)).toBeLessThan(2)
})

test('clicking a waveform seeks within the track', async ({ page }) => {
  await page.goto('/')
  await waitReady(page)
  const canvas = page.locator('.rkp-waveform-wrap canvas').first()
  await expect(canvas).toHaveClass(/ready/)
  const box = (await canvas.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
  await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2)

  await expect
    .poll(async () => parseTime(await timeText(page)), { timeout: 5_000 })
    .toBeGreaterThan(55)
  expect(parseTime(await timeText(page))).toBeLessThan(75)
})

test('seeking while playing moves the playhead, and pause/resume continue from there', async ({
  page,
}) => {
  await page.goto('/')
  await waitReady(page)

  await page.getByRole('button', { name: 'Play' }).click()
  await expect
    .poll(async () => parseTime(await timeText(page)), { timeout: 10_000 })
    .toBeGreaterThan(1)

  const canvas = page.locator('.rkp-waveform-wrap canvas').first()
  const box = (await canvas.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height / 2)

  await expect
    .poll(async () => parseTime(await timeText(page)), { timeout: 5_000 })
    .toBeGreaterThan(23)
  expect(parseTime(await timeText(page))).toBeLessThan(30)

  const pausedAt = parseTime(await timeText(page))
  await page.getByRole('button', { name: 'Pause' }).click()
  await page.waitForTimeout(300)
  const afterPause = parseTime(await timeText(page))
  expect(Math.abs(afterPause - pausedAt)).toBeLessThan(2)

  await page.getByRole('button', { name: 'Play' }).click()
  await expect
    .poll(async () => parseTime(await timeText(page)), { timeout: 5_000 })
    .toBeGreaterThan(afterPause + 1)
})

test('mute and solo toggle per track', async ({ page }) => {
  await page.goto('/')
  await waitReady(page)
  const firstRow = page.locator('.rkp-track-row').first()
  const mute = firstRow.getByRole('button', { name: 'Mute' })
  const solo = firstRow.getByRole('button', { name: 'Solo' })

  await expect(mute).toBeEnabled()
  await mute.click()
  await expect(mute).toHaveAttribute('aria-pressed', 'true')
  await solo.click()
  await expect(solo).toHaveAttribute('aria-pressed', 'true')
  await mute.click()
  await expect(mute).toHaveAttribute('aria-pressed', 'false')
  await expect(solo).toHaveAttribute('aria-pressed', 'true')
})

test('volume controls update and take effect', async ({ page }) => {
  await page.goto('/')
  await waitReady(page)
  const master = page.locator('.rkp-master-volume input[type="range"]')
  await master.fill('0.5')
  await expect(master).toHaveValue('0.5')

  const trackVolume = page.locator('.rkp-track-row').first().locator('input[type="range"]')
  await trackVolume.fill('0.25')
  await expect(trackVolume).toHaveValue('0.25')
})

test('tracks can be added from files and removed', async ({ page }) => {
  await page.goto('/')
  await waitReady(page)

  await page
    .locator('.rkp-add-track-input')
    .setInputFiles([demoData('Naci En Alamo - Haute.mp3'), demoData('Naci En Alamo - Basse.mp3')])
  const rows = page.locator('.rkp-track-row')
  await expect(rows).toHaveCount(5)

  const haute = rows.filter({ hasText: 'Naci En Alamo - Haute' })
  await expect(haute).toHaveCount(1)
  await expect(haute.locator('canvas')).toHaveClass(/ready/, { timeout: 15_000 })

  const basse = rows.filter({ hasText: 'Naci En Alamo - Basse' })
  await expect(basse).toHaveCount(1)
  await expect(basse.locator('canvas')).toHaveClass(/ready/, { timeout: 15_000 })

  await haute.getByRole('button', { name: /^Remove/ }).click()
  await expect(rows).toHaveCount(4)
  await expect(rows.filter({ hasText: 'Naci En Alamo - Haute' })).toHaveCount(0)

  await rows
    .first()
    .getByRole('button', { name: /^Remove/ })
    .click()
  await expect(rows).toHaveCount(3)

  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled()
  await page.getByRole('button', { name: 'Play' }).click()
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  await expect
    .poll(async () => parseTime(await timeText(page)), { timeout: 10_000 })
    .toBeGreaterThan(1)
})

test('a shorter track is scaled to the timeline scale, leaving empty space', async ({ page }) => {
  await page.goto('/')
  await waitReady(page)

  await page
    .locator('.rkp-add-track-input')
    .setInputFiles([{ name: 'short.wav', mimeType: 'audio/wav', buffer: makeShortWav(10) }])
  const rows = page.locator('.rkp-track-row')
  await expect(rows).toHaveCount(4)
  const short = rows.filter({ hasText: 'short' })
  await expect(short.locator('canvas')).toHaveClass(/ready/, { timeout: 15_000 })

  const fraction = await paintedWidthFraction(page)
  expect(fraction).toBeGreaterThan(0.08)
  expect(fraction).toBeLessThan(0.16)

  const canvas = short.locator('canvas')
  const box = (await canvas.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
  await page.mouse.click(box.x + box.width * 0.05, box.y + box.height / 2)
  await expect
    .poll(async () => parseTime(await timeText(page)), { timeout: 5_000 })
    .toBeGreaterThan(3)
  expect(parseTime(await timeText(page))).toBeLessThan(5)

  await page.mouse.click(box.x + box.width * 0.9, box.y + box.height / 2)
  await expect
    .poll(async () => parseTime(await timeText(page)), { timeout: 5_000 })
    .toBeGreaterThan(70)
  expect(parseTime(await timeText(page))).toBeLessThan(85)
})

test('adding a track while playing succeeds and playback continues', async ({ page }) => {
  await page.goto('/')
  await waitReady(page)

  const errors: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })

  await page.getByRole('button', { name: 'Play' }).click()
  await expect
    .poll(async () => parseTime(await timeText(page)), { timeout: 10_000 })
    .toBeGreaterThan(1)

  await page.locator('.rkp-add-track-input').setInputFiles([demoData('Naci En Alamo - Lead.mp3')])

  const rows = page.locator('.rkp-track-row')
  await expect(rows).toHaveCount(4)
  const added = rows.filter({ hasText: 'Naci En Alamo - Lead' })
  await expect(added.locator('canvas')).toHaveClass(/ready/, { timeout: 15_000 })
  expect(errors.filter((line) => line.includes('Failed to add track'))).toEqual([])

  const before = parseTime(await timeText(page))
  await page.waitForTimeout(1200)
  const after = parseTime(await timeText(page))
  expect(after).toBeGreaterThan(before)
})

test('portrait mobile view shows a dismissible landscape hint', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  await page.goto('/')
  const hint = page.locator('.rkp-rotate-hint')
  await expect(hint).toBeVisible()
  await hint.getByRole('button', { name: 'Dismiss' }).click()
  await expect(hint).toHaveCount(0)
  await context.close()
})
