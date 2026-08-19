import { expect, test } from '@playwright/test'

async function waitReady(page: import('@playwright/test').Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 15_000 })
}

function parseTime(text: string): number {
  const current = text.split(' / ')[0] ?? '0:00'
  const [minutes, seconds] = current.split(':').map(Number)
  return (minutes ?? 0) * 60 + (seconds ?? 0)
}

async function timeText(page: import('@playwright/test').Page): Promise<string> {
  return (await page.locator('.rkp-time').textContent()) ?? ''
}

test('readonly demo loads and renders three tracks with painted waveforms', async ({ page }) => {
  await page.goto('/demo/readonly.html')
  await expect(page).toHaveTitle(/readonly/)
  await waitReady(page)

  const rows = page.locator('.rkp-track-row')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText('Soprano')
  await expect(rows.nth(1)).toContainText('Lead')
  await expect(rows.nth(2)).toContainText('Bass')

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
})

test('readonly has no add tracks button', async ({ page }) => {
  await page.goto('/demo/readonly.html')
  await waitReady(page)

  await expect(page.locator('.rkp-btn-add')).toHaveCount(0)
  await expect(page.locator('.rkp-add-track-input')).toHaveCount(0)
})

test('readonly has no remove buttons on tracks', async ({ page }) => {
  await page.goto('/demo/readonly.html')
  await waitReady(page)

  const removeButtons = page.locator('.rkp-btn-remove')
  await expect(removeButtons).toHaveCount(0)
})

test('readonly play and pause control the transport', async ({ page }) => {
  await page.goto('/demo/readonly.html')
  await waitReady(page)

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

test('readonly seeking works via waveform click', async ({ page }) => {
  await page.goto('/demo/readonly.html')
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

test('readonly mute and solo toggle per track', async ({ page }) => {
  await page.goto('/demo/readonly.html')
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

test('readonly volume controls work', async ({ page }) => {
  await page.goto('/demo/readonly.html')
  await waitReady(page)

  const master = page.locator('.rkp-master-volume input[type="range"]')
  await master.fill('0.5')
  await expect(master).toHaveValue('0.5')

  const trackVolume = page.locator('.rkp-track-row').first().locator('input[type="range"]')
  await trackVolume.fill('0.25')
  await expect(trackVolume).toHaveValue('0.25')
})

test('readonly master volume and track controls are visible', async ({ page }) => {
  await page.goto('/demo/readonly.html')
  await waitReady(page)

  await expect(page.locator('.rkp-master-volume')).toBeVisible()
  const controls = page.locator('.rkp-track-controls')
  await expect(controls).toHaveCount(3)
  for (const control of await controls.all()) {
    await expect(control.locator('.rkp-btn-mute')).toBeVisible()
    await expect(control.locator('.rkp-btn-solo')).toBeVisible()
    await expect(control.locator('input[type="range"]')).toBeVisible()
  }
})
