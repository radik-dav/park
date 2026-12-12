import { e2eOwnerPassword } from './support/credentials'
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

/**
 * Review workflow (issue #59): owner гоняет сцену по статусам
 * draft → in_review → approved, правка approved-сцены автоматически
 * возвращает её в черновик (событие «авто» в истории).
 */
const demoScenePath = resolve(__dirname, '../../../examples/demo-scene.pcd')

test('review workflow: ревью цикл и автосброс при правке', async ({ page }) => {
  // Справочник классов мокаем, чтобы тест не зависел от наполнения БД (issue #53).
  await page.route('**/api/classes', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({
        json: [{ id: 'car', label: 'Автомобиль', color: '#3b82f6' }],
      })
    } else {
      await route.continue()
    }
  })

  await page.goto('/')

  // Вход под bootstrap owner (временный пароль из E2E runner, issue #58).
  await page.getByLabel('Имя пользователя').fill('owner')
  await page.getByLabel('Пароль').fill(e2eOwnerPassword())
  await page.getByRole('button', { name: 'Войти' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'ПАРК' })).toBeVisible()

  // Импорт под отдельным именем: сцена critical-path.spec уже есть в общей e2e-БД.
  const sceneBuffer = await readFile(demoScenePath)
  await page.locator('#point-cloud-file-input').setInputFiles({
    name: 'review-scene.pcd',
    mimeType: 'application/octet-stream',
    buffer: sceneBuffer,
  })
  await expect(page.getByText('Файл успешно загружен')).toBeVisible()

  // Новая сцена — черновик; добавляем бокс, чтобы прошло первое автосохранение
  // и сцена получила numeric id в реестре (кнопки перехода активны после него).
  const statusBadge = page.getByTestId('scene-status-badge')
  await expect(statusBadge).toHaveText('Черновик')

  await page.getByRole('button', { name: 'Добавить бокс' }).click()

  const submitButton = page.getByRole('button', { name: 'Отправить на ревью' })
  await expect(submitButton).toBeEnabled()
  await submitButton.click()
  await expect(statusBadge).toHaveText('На ревью')

  // Owner принимает сцену.
  await page.getByRole('button', { name: 'Принять' }).click()
  await expect(statusBadge).toHaveText('Принята')

  // Правка принятой сцены → автосброс в черновик.
  const positionFieldset = page.locator('fieldset').filter({ hasText: 'Позиция (XYZ)' })
  await positionFieldset.getByLabel('X', { exact: true }).fill('2.5')
  await expect(statusBadge).toHaveText('Черновик')

  // История: submit owner'а и автосброс с пометкой «авто».
  await page.getByRole('button', { name: 'История статусов' }).click()
  const historyDialog = page.getByRole('dialog', { name: 'История статусов' })
  await expect(historyDialog).toBeVisible()
  await expect(historyDialog.getByText('Черновик → На ревью')).toBeVisible()
  await expect(historyDialog.getByText('На ревью → Принята')).toBeVisible()
  await expect(historyDialog.getByText('Принята → Черновик')).toBeVisible()
  await expect(historyDialog.getByText('авто')).toBeVisible()
})
