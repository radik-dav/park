import { expect, test, type Page } from '@playwright/test'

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
  await expect(
    page.getByRole('heading', { level: 1, name: 'Приложение разметки облаков точек' })
  ).toBeVisible()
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
  await expect(
    page.getByRole('heading', { level: 1, name: 'Приложение разметки облаков точек' })
  ).toBeVisible()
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
