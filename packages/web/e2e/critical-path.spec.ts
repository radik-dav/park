import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

/** Критический путь MVP: загрузка сцены → аннотирование → экспорт (issue #39). */
const demoScenePath = resolve(__dirname, '../../../examples/demo-scene.pcd')

interface ExportedCuboidItem {
  readonly id: string
  readonly class: string
  readonly position: readonly number[]
  readonly rotation: readonly number[]
  readonly size: readonly number[]
}

test('критический путь: импорт сцены → аннотирование → экспорт JSON', async ({ page }) => {
  // Справочник классов мокаем, чтобы тест не зависел от наполнения БД (issue #53).
  await page.route('**/api/classes', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({
        json: [
          { id: 'car', label: 'Автомобиль', color: '#3b82f6' },
          { id: 'pedestrian', label: 'Пешеход', color: '#ef4444' },
        ],
      })
    } else {
      await route.continue()
    }
  })

  await page.goto('/')

  // Шаг 0 (issue #58): API защищён — входим под bootstrap owner
  // (PCA_OWNER_PASSWORD=e2e-owner-password задан в playwright.config.ts).
  await expect(page.getByRole('heading', { name: 'Point Cloud Annotator' })).toBeVisible()
  await page.getByLabel('Имя пользователя').fill('owner')
  await page.getByLabel('Пароль').fill('e2e-owner-password')
  await page.getByRole('button', { name: 'Войти' }).click()

  await expect(
    page.getByRole('heading', { level: 1, name: 'Приложение разметки облаков точек' })
  ).toBeVisible()

  // Шаг 1: импорт demo-сцены через файловый инпут панели импорта.
  await page.locator('#point-cloud-file-input').setInputFiles(demoScenePath)

  await expect(page.getByText('Файл успешно загружен')).toBeVisible()
  await expect(page.getByText('Точек: 5350')).toBeVisible()
  await expect(page.getByText('Формат: pcd')).toBeVisible()

  // Шаг 2: добавить бокс — он выделяется автоматически, открываются свойства.
  // Дефолтный класс — car, в списке отображается label «Автомобиль».
  await page.getByRole('button', { name: 'Добавить бокс' }).click()

  await expect(page.getByRole('heading', { name: 'Свойства выделенного' })).toBeVisible()
  await expect(page.getByText('Автомобиль').first()).toBeVisible()

  // Шаг 3: изменить класс через выпадающий выбор и позицию по X.
  await page.getByRole('button', { name: 'Класс аннотации' }).click()
  await page.getByRole('option', { name: 'Пешеход' }).click()
  await expect(page.getByText('Пешеход').first()).toBeVisible()

  const positionFieldset = page.locator('fieldset').filter({ hasText: 'Позиция (XYZ)' })
  const positionXInput = positionFieldset.getByLabel('X', { exact: true })
  await positionXInput.fill('1.5')
  await expect(positionXInput).toHaveValue('1.5')

  // Шаг 4: экспорт JSON — проверяем имя и содержимое скачанного файла.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Экспорт JSON' }).click(),
  ])

  expect(download.suggestedFilename()).toBe('demo-scene_annotations.json')

  const downloadedPath = await download.path()
  const exportedItems = JSON.parse(await readFile(downloadedPath, 'utf8')) as ExportedCuboidItem[]

  expect(exportedItems).toHaveLength(1)
  const exportedCuboid = exportedItems[0]
  expect(exportedCuboid?.class).toBe('pedestrian')
  expect(exportedCuboid?.position[0]).toBe(1.5)
  expect(exportedCuboid?.size).toEqual([2, 1, 1.5])
})
