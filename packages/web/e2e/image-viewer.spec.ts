import { expect, test } from '@playwright/test'

// 2×1 PNG создаётся прямо в тесте.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADElEQVR4nGP8zwACAAYIAQFazwZIAAAAAElFTkSuQmCC',
  'base64'
)

test('импорт изображения открывает Canvas viewer', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Имя пользователя').fill('owner')
  await page.getByLabel('Пароль').fill('e2e-owner-password')
  await page.getByRole('button', { name: 'Войти' }).click()

  await page.locator('#point-cloud-file-input').setInputFiles({
    name: 'tiny.png',
    mimeType: 'image/png',
    buffer: png,
  })

  await expect(page.getByText('Файл успешно загружен')).toBeVisible()
  await expect(page.getByRole('img', { name: 'Сцена tiny.png' })).toBeVisible()
  await expect(page.getByText('Размер: 2 × 1 px')).toBeVisible()
  await expect(page.getByText('Объекты (0)')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Добавить бокс' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Библиотека сцен' }).click()
  await page.getByRole('button', { name: 'Открыть сцену tiny.png' }).click()
  await page.locator('#point-cloud-file-input').setInputFiles({
    name: 'tiny.png',
    mimeType: 'image/png',
    buffer: png,
  })
  const canvas = page.getByRole('img', { name: 'Сцена tiny.png' })
  await expect(canvas).toBeVisible()
  const beforeZoom = await canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL())
  await canvas.hover()
  // tiny.png после fit уже имеет масштаб 100 — уменьшаем, а не упираемся в max.
  await page.mouse.wheel(0, 120)
  await expect
    .poll(() => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL()))
    .not.toBe(beforeZoom)

  const beforePan = await canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL())
  const bounds = await canvas.boundingBox()
  if (bounds === null) {
    throw new Error('Canvas viewer недоступен для панорамирования')
  }
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width / 2 + 40, bounds.y + bounds.height / 2 + 20, {
    steps: 5,
  })
  await page.mouse.up()
  await expect
    .poll(() => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL()))
    .not.toBe(beforePan)
})
