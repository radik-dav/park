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
})
