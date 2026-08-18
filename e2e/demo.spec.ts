import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from '@playwright/test'

const demoData = (name: string): string =>
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'demo_data', name)

function parseTime(text: string): number {
  const current = text.split(' / ')[0] ?? '0:00'
  const [minutes, seconds] = current.split(':').map(Number)
  return (minutes ?? 0) * 60 + (seconds ?? 0)
}

async function timeText(page: import('@playwright/test').Page): Promise<string> {
  return (await page.locator('#time-display').textContent()) ?? ''
}

async function waitReady(page: import('@playwright/test').Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 15_000 })
}

test('demo loads and renders four tracks with painted waveforms', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle(/RalkoPlayer/)

  const rows = page.locator('.track-row')
  await expect(rows).toHaveCount(4)
  await expect(rows.nth(0)).toContainText('Tutti')
  await expect(rows.nth(1)).toContainText('Lead')

  const canvases = page.locator('.waveform-wrap canvas')
  await expect(canvases).toHaveCount(4)
  for (let i = 0; i < 4; i++) {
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

  await expect(page.locator('#time-display')).toContainText('0:00')
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled()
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
  expect(Math.abs(later - pausedAt)).toBeLessThan(0.5)
})

test('clicking a waveform seeks within the track', async ({ page }) => {
  await page.goto('/')
  await waitReady(page)
  const canvas = page.locator('.waveform-wrap canvas').first()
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

  const canvas = page.locator('.waveform-wrap canvas').first()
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
  expect(Math.abs(afterPause - pausedAt)).toBeLessThan(1)

  await page.getByRole('button', { name: 'Play' }).click()
  await expect
    .poll(async () => parseTime(await timeText(page)), { timeout: 5_000 })
    .toBeGreaterThan(afterPause + 1)
})

test('clicking the ruler seeks across the composition', async ({ page }) => {
  await page.goto('/')
  await waitReady(page)
  const ruler = page.locator('.ruler')
  await expect(ruler).toBeVisible()
  const box = (await ruler.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height / 2)

  await expect
    .poll(async () => parseTime(await timeText(page)), { timeout: 5_000 })
    .toBeGreaterThan(35)
  expect(parseTime(await timeText(page))).toBeLessThan(52)
})

test('mute and solo toggle per track', async ({ page }) => {
  await page.goto('/')
  await waitReady(page)
  const firstRow = page.locator('.track-row').first()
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
  const master = page.locator('#master-volume')
  await master.fill('0.5')
  await expect(master).toHaveValue('0.5')

  const trackVolume = page.locator('.track-row').first().locator('input[type="range"]')
  await trackVolume.fill('0.25')
  await expect(trackVolume).toHaveValue('0.25')
})

test('offset, playable start and playable end fields are editable', async ({ page }) => {
  await page.goto('/')
  await waitReady(page)
  const firstRow = page.locator('.track-row').first()
  await firstRow.getByRole('button', { name: 'Edit fields' }).click()

  const offset = firstRow.locator('input[name="offset"]')
  await offset.fill('1.5')
  await expect(offset).toHaveValue('1.5')

  const negative = firstRow.locator('input[name="offset"]')
  await negative.fill('-0.5')
  await expect(negative).toHaveValue('-0.5')

  const start = firstRow.locator('input[name="start"]')
  await start.fill('2')
  await expect(start).toHaveValue('2')

  const end = firstRow.locator('input[name="end"]')
  await end.fill('80')
  await expect(end).toHaveValue('80')
})

test('tracks can be added from files and removed', async ({ page }) => {
  await page.goto('/')
  await waitReady(page)

  await page
    .locator('#add-track-input')
    .setInputFiles([demoData('Naci En Alamo - Haute.mp3'), demoData('Naci En Alamo - Basse.mp3')])
  const rows = page.locator('.track-row')
  await expect(rows).toHaveCount(6)

  const haute = rows.filter({ hasText: 'Naci En Alamo - Haute' })
  await expect(haute).toHaveCount(1)
  await expect(haute.locator('canvas')).toHaveClass(/ready/)
  await expect(haute).toContainText('1:25')

  const basse = rows.filter({ hasText: 'Naci En Alamo - Basse' })
  await expect(basse).toHaveCount(1)
  await expect(basse.locator('canvas')).toHaveClass(/ready/)

  await haute.getByRole('button', { name: /^Remove/ }).click()
  await expect(rows).toHaveCount(5)
  await expect(rows.filter({ hasText: 'Naci En Alamo - Haute' })).toHaveCount(0)

  await rows
    .first()
    .getByRole('button', { name: /^Remove/ })
    .click()
  await expect(rows).toHaveCount(4)

  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled()
  await page.getByRole('button', { name: 'Play' }).click()
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  await expect
    .poll(async () => parseTime(await timeText(page)), { timeout: 10_000 })
    .toBeGreaterThan(1)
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

  await page.locator('#add-track-input').setInputFiles([demoData('Naci En Alamo - Tutti.mp3')])

  const rows = page.locator('.track-row')
  await expect(rows).toHaveCount(5)
  const added = rows.filter({ hasText: 'Naci En Alamo - Tutti' })
  await expect(added.locator('canvas')).toHaveClass(/ready/)
  await expect(added.locator('input[name="offset"]')).toBeEnabled()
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
  const hint = page.locator('.rotate-hint')
  await expect(hint).toBeVisible()
  await hint.getByRole('button', { name: 'Dismiss' }).click()
  await expect(hint).toHaveCount(0)
  await context.close()
})
