import { e2eOwnerPassword } from './support/credentials'
// Сквозные e2e-сценарии экспорта image-сцен (issue #151, QA-137-03/04):
// polygon → reload → экспорт COCO с segmentation, скачивание YOLO-архива.
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import { expect, test, type Page } from '@playwright/test'

// 2×1 PNG создаётся прямо в тесте.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADElEQVR4nGP8zwACAAYIAQFazwZIAAAAAElFTkSuQmCC',
  'base64'
)

async function login(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByLabel('Имя пользователя').fill('owner')
  await page.getByLabel('Пароль').fill(e2eOwnerPassword())
  await page.getByRole('button', { name: 'Войти' }).click()
  await expect(page.getByRole('button', { name: 'Выйти' })).toBeVisible()
}

async function importNewImage(page: Page, fileName: string): Promise<void> {
  const initialSave = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/annotations') && response.request().method() === 'POST'
  )
  await page.locator('#point-cloud-file-input').setInputFiles({
    name: fileName,
    mimeType: 'image/png',
    buffer: png,
  })
  expect((await initialSave).status()).toBe(200)
  await expect(page.getByRole('img', { name: `Сцена ${fileName}` })).toBeVisible()
}

async function createAndSelectClass(page: Page, label: string): Promise<void> {
  await page.getByRole('button', { name: 'Классы…' }).click()
  await page.getByRole('button', { name: '+ Добавить класс' }).click()
  await page.getByLabel('Название нового класса').fill(label)
  await page.getByRole('button', { name: 'Создать', exact: true }).click()
  await expect(page.getByLabel(`Название класса ${label.toLowerCase()}`)).toBeVisible()
  await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
  await page.getByLabel('Класс новых объектов').click()
  await page.getByRole('option', { name: label, exact: true }).click()
}

interface CocoDocument {
  readonly images: readonly { readonly file_name: string }[]
  readonly annotations: readonly {
    readonly bbox: readonly number[]
    readonly segmentation?: readonly (readonly number[])[]
  }[]
}

test('polygon → reload → экспорт COCO содержит segmentation', async ({ page }) => {
  await login(page)
  await importNewImage(page, 'export-coco.png')
  await createAndSelectClass(page, 'export-coco-class')
  await page.getByRole('button', { name: 'Полигон (P)' }).click()

  const canvas = page.getByRole('img', { name: 'Сцена export-coco.png' })
  const bounds = await canvas.boundingBox()
  if (bounds === null) {
    throw new Error('Canvas недоступен')
  }
  const at = (fx: number, fy: number): { x: number; y: number } => ({
    x: bounds.x + bounds.width * fx,
    y: bounds.y + bounds.height * fy,
  })
  for (const [fx, fy] of [
    [0.4, 0.4],
    [0.6, 0.4],
    [0.5, 0.6],
  ] as const) {
    const point = at(fx, fy)
    await page.mouse.click(point.x, point.y)
  }
  await page.keyboard.press('Enter')
  await expect(page.getByText('Объекты (1)')).toBeVisible()

  // Reload: разметка восстанавливается из автосейва, экспорт идёт из восстановленного документа.
  await page.reload()
  await page.getByRole('button', { name: 'Открыть сцену export-coco.png' }).click()
  await page.locator('#point-cloud-file-input').setInputFiles({
    name: 'export-coco.png',
    mimeType: 'image/png',
    buffer: png,
  })
  await expect(page.getByText('Объекты (1)')).toBeVisible()

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Экспорт COCO' }).click(),
  ])
  expect(download.suggestedFilename()).toBe('export-coco_coco.json')

  const document = JSON.parse(await readFile(await download.path(), 'utf8')) as CocoDocument
  expect(document.images[0]?.file_name).toBe('export-coco.png')
  expect(document.annotations).toHaveLength(1)
  const annotation = document.annotations[0]
  expect(annotation?.bbox).toHaveLength(4)
  expect(annotation?.segmentation?.[0]?.length).toBeGreaterThanOrEqual(6)
})

test('экспорт YOLO скачивает zip с labels и classes.txt', async ({ page }) => {
  await login(page)
  await importNewImage(page, 'export-yolo.png')
  await createAndSelectClass(page, 'export-yolo-class')
  await page.getByRole('button', { name: 'Прямоугольник (R)' }).click()

  const canvas = page.getByRole('img', { name: 'Сцена export-yolo.png' })
  const bounds = await canvas.boundingBox()
  if (bounds === null) {
    throw new Error('Canvas недоступен')
  }
  const centerX = bounds.x + bounds.width / 2
  const centerY = bounds.y + bounds.height / 2
  const save = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/annotations') && response.request().method() === 'POST'
  )
  await page.mouse.move(centerX - 150, centerY - 120)
  await page.mouse.down()
  await page.mouse.move(centerX + 150, centerY + 120, { steps: 6 })
  await page.mouse.up()
  expect((await save).status()).toBe(200)
  await expect(page.getByText('Объекты (1)')).toBeVisible()

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Экспорт YOLO' }).click(),
  ])
  expect(download.suggestedFilename()).toBe('export-yolo_yolo.zip')

  const content = await readFile(await download.path())
  const entries = Object.keys(unzipSync(content)).sort()
  expect(entries).toEqual(['classes.txt', 'labels/export-yolo.txt'])
  const labels = new TextDecoder().decode(unzipSync(content)['labels/export-yolo.txt'])
  expect(labels.trim().split(' ')).toHaveLength(5)
})
