import { e2eOwnerPassword } from './support/credentials'
import { expect, test, type Page } from '@playwright/test'

const apiPort = process.env['E2E_API_PORT'] ?? '8091'
const apiBase = `http://localhost:${apiPort}`

/** Вход через UI и ожидание завершения аутентификации (auth-only элемент header). */
async function loginThroughUi(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByLabel('Имя пользователя').fill('owner')
  await page.getByLabel('Пароль').fill(e2eOwnerPassword())
  await page.getByRole('button', { name: 'Войти' }).click()
  await expect(page.getByTitle('Роль: owner')).toBeVisible()
}

test('cookie сохраняет вход после reload и очищается logout', async ({ page }) => {
  await loginThroughUi(page)
  expect(await page.evaluate(() => localStorage.getItem('pca.auth.token'))).toBeNull()
  expect(await page.evaluate(() => document.cookie)).not.toContain('park_session')

  // Reload: shell появляется только после подтверждённой cookie-сессии.
  await page.reload()
  await expect(page.getByTitle('Роль: owner')).toBeVisible()
  await page.getByRole('button', { name: 'Выйти' }).click()
  await expect(page.getByRole('button', { name: 'Войти' })).toBeVisible()

  const status = await page.evaluate(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/scenes`, { credentials: 'include' })
    return response.status
  }, apiBase)
  expect(status).toBe(401)
})
