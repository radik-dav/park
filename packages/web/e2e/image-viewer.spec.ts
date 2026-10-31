import { readFile } from 'node:fs/promises'

import { expect, test, type Page } from '@playwright/test'

// 2×1 PNG создаётся прямо в тесте.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAADElEQVR4nGP8zwACAAYIAQFazwZIAAAAAElFTkSuQmCC',
  'base64'
)

async function login(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByLabel('Имя пользователя').fill('owner')
  await page.getByLabel('Пароль').fill('e2e-owner-password')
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
  await page.keyboard.down('Space')
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width / 2 + 40, bounds.y + bounds.height / 2 + 20, {
    steps: 5,
  })
  await page.mouse.up()
  await page.keyboard.up('Space')
  await expect
    .poll(() => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL()))
    .not.toBe(beforePan)
})

const existingImageDocument = {
  formatVersion: '2.0.0',
  scene: {
    id: 'reviewed-image.png',
    name: 'reviewed-image.png',
    sourceImage: { relativePath: 'reviewed-image.png', width: 2, height: 1 },
  },
  classDefinitions: [{ id: 'scratch', label: 'Царапина', color: '#ff00ff' }],
  tags: ['keep-me'],
  objects: [
    {
      id: 'rect-1',
      class: { id: 'scratch' },
      shape: { type: 'rect', rect: { x: 0, y: 0, width: 1, height: 1 } },
    },
  ],
} as const

async function seedReviewedImage(page: Page, sceneKey: string): Promise<void> {
  const apiBase = `http://localhost:${process.env['E2E_API_PORT'] ?? '8091'}`
  const result = await page.evaluate(
    async ({ apiBase: baseUrl, sceneKey: key, annotationDocument }) => {
      const token = window.localStorage.getItem('pca.auth.token')
      if (token === null) {
        throw new Error('Нет токена для подготовки image-сцены')
      }
      const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
      const saveResponse = await fetch(`${baseUrl}/api/annotations`, {
        method: 'POST',
        headers,
        body: JSON.stringify(annotationDocument),
      })
      const scenesResponse = await fetch(`${baseUrl}/api/scenes`, { headers })
      const scenes = (await scenesResponse.json()) as readonly {
        id: number
        sceneKey: string
      }[]
      const sceneId = scenes.find((scene) => scene.sceneKey === key)?.id
      if (sceneId === undefined) {
        return { saveStatus: saveResponse.status, statusStatus: 0 }
      }
      const statusResponse = await fetch(`${baseUrl}/api/scenes/${String(sceneId)}/status`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ to: 'in_review' }),
      })
      return { saveStatus: saveResponse.status, statusStatus: statusResponse.status }
    },
    {
      apiBase,
      sceneKey,
      annotationDocument: {
        ...existingImageDocument,
        scene: {
          ...existingImageDocument.scene,
          id: sceneKey,
          name: sceneKey,
          sourceImage: { ...existingImageDocument.scene.sourceImage, relativePath: sceneKey },
        },
      },
    }
  )
  expect(result).toEqual({ saveStatus: 200, statusStatus: 201 })
}

test('reopen не перезаписывает non-empty image v2 и non-draft status', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Имя пользователя').fill('owner')
  await page.getByLabel('Пароль').fill('e2e-owner-password')
  await page.getByRole('button', { name: 'Войти' }).click()
  await expect(page.getByRole('button', { name: 'Выйти' })).toBeVisible()
  await seedReviewedImage(page, 'reviewed-image.png')
  let saveRequests = 0
  await page.route('**/api/annotations', async (route) => {
    if (route.request().method() === 'POST') {
      saveRequests += 1
    }
    await route.continue()
  })

  await page.reload()
  await page.getByRole('button', { name: 'Открыть сцену reviewed-image.png' }).click()
  await page.locator('#point-cloud-file-input').setInputFiles({
    name: 'reviewed-image.png',
    mimeType: 'image/png',
    buffer: png,
  })

  await expect(page.getByText('Файл успешно загружен')).toBeVisible()
  await expect(page.getByTestId('scene-status-badge')).toHaveText('На ревью')
  expect(saveRequests).toBe(0)
  const apiBase = `http://localhost:${process.env['E2E_API_PORT'] ?? '8091'}`
  const restoredDocument = await page.evaluate(async (baseUrl) => {
    const token = window.localStorage.getItem('pca.auth.token')
    const response = await fetch(`${baseUrl}/api/annotations/reviewed-image.png`, {
      headers: { Authorization: `Bearer ${token ?? ''}` },
    })
    return (await response.json()) as unknown
  }, apiBase)
  expect(restoredDocument).toMatchObject({
    classDefinitions: existingImageDocument.classDefinitions,
    tags: existingImageDocument.tags,
    objects: existingImageDocument.objects,
  })
})

test('ошибка загрузки image-документа запрещает первичное сохранение', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Имя пользователя').fill('owner')
  await page.getByLabel('Пароль').fill('e2e-owner-password')
  await page.getByRole('button', { name: 'Войти' }).click()
  await expect(page.getByRole('button', { name: 'Выйти' })).toBeVisible()
  await seedReviewedImage(page, 'load-error-image.png')
  let saveRequests = 0
  await page.route('**/api/annotations', async (route) => {
    if (route.request().method() === 'POST') {
      saveRequests += 1
    }
    await route.continue()
  })
  await page.route('**/api/annotations/load-error-image.png', async (route) => {
    await route.fulfill({ status: 500, json: { error: 'load failed' } })
  })

  await page.reload()
  await page.getByRole('button', { name: 'Открыть сцену load-error-image.png' }).click()
  await page.locator('#point-cloud-file-input').setInputFiles({
    name: 'load-error-image.png',
    mimeType: 'image/png',
    buffer: png,
  })

  await expect(page.getByText('Не удалось загрузить аннотации сцены').first()).toBeVisible()
  expect(saveRequests).toBe(0)
})

test('rect сохраняется и восстанавливается после reload', async ({ page }) => {
  await login(page)
  await importNewImage(page, 'rect.png')
  await createAndSelectClass(page, 'rect-class')
  await page.getByRole('button', { name: 'Прямоугольник (R)' }).click()

  const canvas = page.getByRole('img', { name: 'Сцена rect.png' })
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
  await page.mouse.move(centerX - 60, centerY - 50)
  await page.mouse.down()
  await page.mouse.move(centerX + 60, centerY + 50, { steps: 6 })
  await page.mouse.up()
  expect((await save).status()).toBe(200)
  await expect(page.getByText('Объекты (1)')).toBeVisible()

  await page.reload()
  await page.getByRole('button', { name: 'Открыть сцену rect.png' }).click()
  await page.locator('#point-cloud-file-input').setInputFiles({
    name: 'rect.png',
    mimeType: 'image/png',
    buffer: png,
  })
  await expect(page.getByText('Объекты (1)')).toBeVisible()
})

test('polygon завершается Enter, undo/redo сохраняют три вершины без duplicate tail', async ({
  page,
}) => {
  await login(page)
  await importNewImage(page, 'polygon.png')
  await createAndSelectClass(page, 'polygon-class')
  await page.getByRole('button', { name: 'Полигон (P)' }).click()

  const canvas = page.getByRole('img', { name: 'Сцена polygon.png' })
  const bounds = await canvas.boundingBox()
  if (bounds === null) {
    throw new Error('Canvas недоступен')
  }
  const centerX = bounds.x + bounds.width / 2
  const centerY = bounds.y + bounds.height / 2
  await page.mouse.click(centerX - 30, centerY - 20)
  await page.mouse.click(centerX + 30, centerY - 20)
  await page.mouse.click(centerX, centerY + 20)
  const createSave = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/annotations') && response.request().method() === 'POST'
  )
  await page.keyboard.press('Enter')
  expect((await createSave).status()).toBe(200)
  await expect(page.getByText('Объекты (1)')).toBeVisible()

  const undoSave = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/annotations') && response.request().method() === 'POST'
  )
  await page.getByRole('button', { name: 'Отменить (Ctrl+Z)' }).click()
  expect((await undoSave).status()).toBe(200)
  await expect(page.getByText('Объекты (0)')).toBeVisible()

  const redoSave = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/annotations') && response.request().method() === 'POST'
  )
  await page.getByRole('button', { name: 'Повторить (Ctrl+Shift+Z)' }).click()
  expect((await redoSave).status()).toBe(200)
  await expect(page.getByText('Объекты (1)')).toBeVisible()

  const document = (await redoSave).request().postDataJSON() as {
    readonly objects: readonly [
      {
        readonly shape: {
          readonly type: string
          readonly polygon?: {
            readonly points: readonly { readonly x: number; readonly y: number }[]
          }
        }
      },
    ]
  }
  const shape = document.objects[0].shape
  expect(shape.type).toBe('polygon')
  expect(shape.polygon?.points).toHaveLength(3)
  expect(
    new Set(shape.polygon?.points.map((point) => `${String(point.x)}:${String(point.y)}`)).size
  ).toBe(3)
})

test('image rect экспортируется в COCO JSON', async ({ page }) => {
  await login(page)
  await importNewImage(page, 'coco-export.png')
  await createAndSelectClass(page, 'coco-class')
  await page.getByRole('button', { name: 'Прямоугольник (R)' }).click()

  const canvas = page.getByRole('img', { name: 'Сцена coco-export.png' })
  const bounds = await canvas.boundingBox()
  if (bounds === null) {
    throw new Error('Canvas недоступен')
  }
  const centerX = bounds.x + bounds.width / 2
  const centerY = bounds.y + bounds.height / 2
  await page.mouse.move(centerX - 60, centerY - 50)
  await page.mouse.down()
  await page.mouse.move(centerX + 60, centerY + 50, { steps: 6 })
  await page.mouse.up()
  await expect(page.getByText('Объекты (1)')).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Экспорт COCO' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('coco-export_coco.json')
  const path = await download.path()
  const document = JSON.parse(await readFile(path, 'utf8')) as {
    readonly images: readonly [
      {
        readonly id: number
        readonly file_name: string
        readonly width: number
        readonly height: number
      },
    ]
    readonly categories: readonly { readonly id: number; readonly name: string }[]
    readonly annotations: readonly [
      {
        readonly id: number
        readonly image_id: number
        readonly category_id: number
        readonly bbox: readonly [number, number, number, number]
        readonly area: number
        readonly iscrowd: number
      },
    ]
  }
  expect(document.images).toEqual([{ id: 1, file_name: 'coco-export.png', width: 2, height: 1 }])
  const category = document.categories.find((definition) => definition.name === 'coco-class')
  expect(category).toBeDefined()
  expect(document.annotations).toHaveLength(1)
  const [annotation] = document.annotations
  expect(annotation).toMatchObject({ id: 1, image_id: 1, category_id: category?.id, iscrowd: 0 })
  const [x, y, width, height] = annotation.bbox
  expect(x).toBeGreaterThanOrEqual(0)
  expect(y).toBeGreaterThanOrEqual(0)
  expect(width).toBeGreaterThan(0)
  expect(height).toBeGreaterThan(0)
  expect(x + width).toBeLessThanOrEqual(2)
  expect(y + height).toBeLessThanOrEqual(1)
  expect(annotation.area).toBe(width * height)
})
