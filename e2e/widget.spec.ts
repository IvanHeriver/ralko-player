import { expect, test } from '@playwright/test'

async function waitReady(page: import('@playwright/test').Page): Promise<void> {
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled({ timeout: 15_000 })
}

test('widget options hide features and apply styling', async ({ page }) => {
  await page.goto('/demo/options.html')
  await expect(page).toHaveTitle(/widget options/)
  await waitReady(page)

  const rows = page.locator('.rkp-track-row')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('Lead')
  await expect(rows.nth(1)).toContainText('Basse')

  for (const canvas of await page.locator('.rkp-waveform-wrap canvas').all()) {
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

  await expect(page.locator('.rkp-btn-add')).toHaveCount(0)
  await expect(page.locator('.rkp-master-volume')).toHaveCount(0)
  await expect(page.locator('.rkp-track-controls')).toHaveCount(0)
  await expect(page.locator('.rkp-rotate-hint')).toHaveCount(0)

  const wrap = page.locator('.rkp-waveform-wrap').first()
  const box = (await wrap.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 }
  expect(Math.round(box.height)).toBe(96)
})

test('widget with trimmed options still plays', async ({ page }) => {
  await page.goto('/demo/options.html')
  await waitReady(page)

  await page.getByRole('button', { name: 'Play' }).click()
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  await expect
    .poll(
      async () => {
        const text = (await page.locator('.rkp-time').textContent()) ?? '0:00'
        const current = text.split(' / ')[0] ?? '0:00'
        const [minutes, seconds] = current.split(':').map(Number)
        return (minutes ?? 0) * 60 + (seconds ?? 0)
      },
      { timeout: 10_000 },
    )
    .toBeGreaterThan(1)
})
