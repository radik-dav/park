import { expect, test, type Page } from '@playwright/test'

const apiPort = process.env['E2E_API_PORT'] ?? '8091'
const apiBase = `http://localhost:${apiPort}`

async function loginThroughUi(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByLabel('Имя пользователя').fill('owner')
  await page.getByLabel('Пароль').fill('e2e-owner-password')
  await page.getByRole('button', { name: 'Войти' }).click()
  await expect(page.getByRole('button', { name: 'Выйти' })).toBeVisible()
}

test('cookie сохраняет вход после reload и очищается logout', async ({ page }) => {
  await loginThroughUi(page)
  expect(await page.evaluate(() => localStorage.getItem('pca.auth.token'))).toBeNull()
  expect(await page.evaluate(() => document.cookie)).not.toContain('park_session')

  await page.reload()
  await expect(page.getByRole('button', { name: 'Выйти' })).toBeVisible()
  await page.getByRole('button', { name: 'Выйти' }).click()
  await expect(page.getByRole('button', { name: 'Войти' })).toBeVisible()

  const status = await page.evaluate(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/scenes`, { credentials: 'include' })
    return response.status
  }, apiBase)
  expect(status).toBe(401)
})

test('legacy Bearer заменяется на cookie только после подтверждения', async ({ page, request }) => {
  const login = await request.post(`${apiBase}/api/auth/login`, {
    data: { username: 'owner', password: 'e2e-owner-password' },
  })
  expect(login.status()).toBe(200)
  const setCookie = login.headers()['set-cookie']
  expect(setCookie).toBeDefined()
  if (setCookie === undefined) {
    throw new Error('Нет Set-Cookie для legacy-миграции')
  }
  const match = /^park_session=([^;]+)/.exec(setCookie)
  if (match?.[1] === undefined) {
    throw new Error('Нет park_session для legacy-миграции')
  }
  const legacyToken = match[1]
  await page.goto('/')
  await page.evaluate((token) => {
    localStorage.setItem('pca.auth.token', token)
  }, legacyToken)
  await page.reload()

  await expect(page.getByRole('button', { name: 'Выйти' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('pca.auth.token'))).toBeNull()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Выйти' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('pca.auth.token'))).toBeNull()
})
