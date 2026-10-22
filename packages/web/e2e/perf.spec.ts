import { expect, test, type Page } from '@playwright/test'
import { existsSync, mkdirSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

/**
 * Perf benchmark больших сцен (issue #108, спека docs/superpowers/specs/2026-10-22-perf-benchmark-design.md).
 *
 * Весь describe пропускается, если PERF !== '1': CI и обычный `test:e2e`
 * эту спеку не выполняют (perf-замеры на общих раннерах бессмысленны).
 *
 * Прогон: PERF=1 E2E_PORT=5180 E2E_API_PORT=8095 corepack pnpm -F web perf:run
 * Число прогонов на файл — PERF_RUNS (дефолт 3). Результаты накапливаются
 * в tmp/perf-results/latest/<scene>.json между запусками, поэтому длинный
 * benchmark можно гонять частями (добираются только недостающие прогоны);
 * в отчёт идёт медиана.
 */

const PERF_ENABLED = process.env['PERF'] === '1'
const parsedRuns = Number.parseInt(process.env['PERF_RUNS'] ?? '3', 10)
const RUNS_PER_INVOCATION = Number.isNaN(parsedRuns) || parsedRuns < 1 ? 3 : parsedRuns

const SCENES_DIR = resolve(__dirname, '../../../tmp/perf-scenes')
const RESULTS_DIR = resolve(__dirname, '../../../tmp/perf-results')
const LATEST_RESULTS_DIR = resolve(RESULTS_DIR, 'latest')

const VIEWPORT = { width: 1280, height: 800 }
const FPS_WINDOW_MS = 3_000
// Импорт 10–20M точек занимает минуты — таймауты на порядок больше обычных e2e.
const IMPORT_TIMEOUT_MS = 900_000
const TEST_TIMEOUT_MS = 3_600_000

interface SceneSpec {
  readonly file: string
  readonly points: number
}

/** Порядок — по возрастанию «веса»: сначала дешёвые сцены. */
const SCENES: readonly SceneSpec[] = [
  { file: 'scene-1m.pcd', points: 1_000_000 },
  { file: 'scene-5m.pcd', points: 5_000_000 },
  { file: 'scene-5m.ply', points: 5_000_000 },
  { file: 'scene-10m.pcd', points: 10_000_000 },
  { file: 'scene-10m.ply', points: 10_000_000 },
  { file: 'scene-20m.ply', points: 20_000_000 },
]

interface RunMetrics {
  readonly importMs: number
  readonly heapBytes: number
  readonly firstFrameMs: number
  readonly fpsIdleAvg: number
  readonly fpsIdleP1: number
  readonly fpsOrbitAvg: number
  readonly fpsOrbitP1: number
}

interface SceneReport {
  readonly file: string
  readonly points: number
  readonly runs: RunMetrics[]
  readonly median: RunMetrics
}

interface BenchmarkReport {
  readonly startedAt: string
  readonly viewport: typeof VIEWPORT
  readonly userAgent: string
  readonly files: SceneReport[]
}

const reportTimestamp = new Date().toISOString().replaceAll(':', '-')

async function ensureLoggedIn(page: Page): Promise<void> {
  await page.goto('/')
  const passwordInput = page.getByLabel('Пароль')
  // isVisible() не ждёт рендер — ждём явно, иначе возможна гонка с пропуском логина.
  const isLoginVisible = await passwordInput
    .waitFor({ state: 'visible', timeout: 5_000 })
    .then(() => true)
    .catch(() => false)
  if (isLoginVisible) {
    // Пароль задаётся в playwright.config.ts (PCA_OWNER_PASSWORD=e2e-owner-password).
    await page.getByLabel('Имя пользователя').fill('owner')
    await passwordInput.fill('e2e-owner-password')
    await page.getByRole('button', { name: 'Войти' }).click()
  }
  await expect(
    page.getByRole('heading', { level: 1, name: 'Приложение разметки облаков точек' })
  ).toBeVisible()
}

/** rAF-счётчик длительностей кадров в течение windowMs. */
async function collectFrameDeltas(page: Page, windowMs: number): Promise<number[]> {
  return page.evaluate(
    (durationMs): Promise<number[]> =>
      new Promise((resolvePromise) => {
        const deltas: number[] = []
        let last = performance.now()
        const started = last
        const tick = (now: number): void => {
          deltas.push(now - last)
          last = now
          if (now - started < durationMs) {
            requestAnimationFrame(tick)
          } else {
            resolvePromise(deltas)
          }
        }
        requestAnimationFrame(tick)
      }),
    windowMs
  )
}

interface FpsSummary {
  readonly avg: number
  readonly p1: number
}

/** avg — средний FPS; p1 — 1-й перцентиль FPS (99-й перцентиль длительности кадра, ловит фризы). */
function summarizeFps(deltas: readonly number[]): FpsSummary {
  if (deltas.length === 0) {
    return { avg: 0, p1: 0 }
  }
  const total = deltas.reduce((sum, delta) => sum + delta, 0)
  const meanDelta = total / deltas.length
  const sorted = [...deltas].sort((a, b) => a - b)
  const p99Index = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))
  const worstDelta = sorted[p99Index] ?? meanDelta
  return { avg: 1000 / meanDelta, p1: 1000 / worstDelta }
}

/** Орбита камеры: круговой drag мышью по canvas, пока идёт замер FPS. */
async function orbitCamera(page: Page, durationMs: number): Promise<void> {
  const canvas = page.locator('canvas').first()
  const box = await canvas.boundingBox()
  if (box === null) {
    return
  }
  const centerX = box.x + box.width / 2
  const centerY = box.y + box.height / 2
  const radius = Math.min(box.width, box.height) / 4
  // На 10–20M точках кадр рендерится ~1 с: каждое mouse-событие ждёт
  // main thread рендерера, поэтому движений должно быть МАЛО (8 на окно).
  const steps = 8
  const stepMs = durationMs / steps
  await page.mouse.move(centerX + radius, centerY)
  await page.mouse.down()
  for (let step = 1; step <= steps; step += 1) {
    const angle = (step / 4) * Math.PI
    await page.mouse.move(centerX + Math.cos(angle) * radius, centerY + Math.sin(angle) * radius)
    await page.waitForTimeout(stepMs)
  }
  await page.mouse.up()
}

async function measureRun(page: Page, scenePath: string): Promise<RunMetrics> {
  // Свежий документ на каждый прогон — heap предыдущей сцены не влияет.
  await page.goto('/')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Приложение разметки облаков точек' })
  ).toBeVisible()

  const importStarted = Date.now()
  await page.locator('#point-cloud-file-input').setInputFiles(scenePath)
  await expect(page.getByText('Файл успешно загружен')).toBeVisible({
    timeout: IMPORT_TIMEOUT_MS,
  })
  const importMs = Date.now() - importStarted

  // Время до первого кадра после появления сцены. После #110 парсинг идёт в worker,
  // поэтому toast «Файл успешно загружен» означает «сцена отдана в viewer», а не
  // «main thread свободен после парсинга». Замер остаётся валидным: postMessage с
  // transferable buffer и построение BufferAttribute — main-thread работа, которая
  // всё ещё может отодвинуть первый кадр; метрика ловит именно это.
  const firstFrameMs = await page.evaluate(
    (): Promise<number> =>
      new Promise((resolvePromise) => {
        const t0 = performance.now()
        requestAnimationFrame(() => {
          resolvePromise(performance.now() - t0)
        })
      })
  )

  // performance.memory — Chromium-only; e2e и так гоняются только на Chromium.
  const heapBytes = await page.evaluate((): number => {
    const perf = performance as Performance & { memory?: { usedJSHeapSize?: number } }
    return perf.memory?.usedJSHeapSize ?? 0
  })

  const idleDeltas = await collectFrameDeltas(page, FPS_WINDOW_MS)
  const idle = summarizeFps(idleDeltas)

  const orbitDeltasPromise = collectFrameDeltas(page, FPS_WINDOW_MS)
  await orbitCamera(page, FPS_WINDOW_MS)
  const orbit = summarizeFps(await orbitDeltasPromise)

  return {
    importMs,
    heapBytes,
    firstFrameMs,
    fpsIdleAvg: idle.avg,
    fpsIdleP1: idle.p1,
    fpsOrbitAvg: orbit.avg,
    fpsOrbitP1: orbit.p1,
  }
}

function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  const lower = sorted[mid]
  if (lower === undefined) {
    return 0
  }
  if (sorted.length % 2 === 1) {
    return lower
  }
  const upper = sorted[mid - 1]
  return upper === undefined ? lower : (lower + upper) / 2
}

function medianMetrics(runs: readonly RunMetrics[]): RunMetrics {
  return {
    importMs: medianOf(runs.map((run) => run.importMs)),
    heapBytes: medianOf(runs.map((run) => run.heapBytes)),
    firstFrameMs: medianOf(runs.map((run) => run.firstFrameMs)),
    fpsIdleAvg: medianOf(runs.map((run) => run.fpsIdleAvg)),
    fpsIdleP1: medianOf(runs.map((run) => run.fpsIdleP1)),
    fpsOrbitAvg: medianOf(runs.map((run) => run.fpsOrbitAvg)),
    fpsOrbitP1: medianOf(runs.map((run) => run.fpsOrbitP1)),
  }
}

function formatMb(bytes: number): string {
  return (bytes / 1024 / 1024).toFixed(0)
}

function formatSec(ms: number): string {
  return (ms / 1000).toFixed(1)
}

async function readExistingReport(sceneFile: string): Promise<SceneReport | null> {
  const path = resolve(LATEST_RESULTS_DIR, `${sceneFile}.json`)
  if (!existsSync(path)) {
    return null
  }
  return JSON.parse(await readFile(path, 'utf8')) as SceneReport
}

test.describe('perf benchmark (issue #108)', () => {
  test.skip(!PERF_ENABLED, 'perf-замеры запускаются только с PERF=1')
  test.describe.configure({ mode: 'serial' })
  test.setTimeout(TEST_TIMEOUT_MS)
  test.use({ viewport: VIEWPORT })

  let userAgent = ''

  test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage()
    userAgent = await page.evaluate(() => navigator.userAgent)
    await page.close()
    mkdirSync(LATEST_RESULTS_DIR, { recursive: true })
  })

  for (const scene of SCENES) {
    test(`${scene.file}: импорт, heap, FPS, первый кадр`, async ({ page }) => {
      const scenePath = resolve(SCENES_DIR, scene.file)
      test.skip(
        !existsSync(scenePath),
        `нет сцены ${scene.file} — запустите corepack pnpm perf:scenes`
      )

      // PERF_RUNS — ЦЕЛЕВОЕ число прогонов на файл; в одном запуске делаем
      // только недостающие (длинный benchmark можно добивать частями).
      const existingBefore = await readExistingReport(scene.file)
      const runsToDo = Math.max(0, RUNS_PER_INVOCATION - (existingBefore?.runs.length ?? 0))
      if (runsToDo === 0) {
        console.log(
          `[perf] ${scene.file}: уже есть ${String(RUNS_PER_INVOCATION)} прогонов, пропуск`
        )
      }

      if (runsToDo > 0) {
        await ensureLoggedIn(page)
      }

      for (let run = 0; run < runsToDo; run += 1) {
        const metrics = await measureRun(page, scenePath)
        // Пишем после КАЖДОГО прогона: при обрыве длинного benchmark
        // завершённые замеры не теряются; прогоны накапливаются между запусками.
        const existing = await readExistingReport(scene.file)
        const allRuns = [...(existing?.runs ?? []), metrics]
        const report: SceneReport = {
          file: scene.file,
          points: scene.points,
          runs: allRuns,
          median: medianMetrics(allRuns),
        }
        await writeFile(
          resolve(LATEST_RESULTS_DIR, `${scene.file}.json`),
          `${JSON.stringify(report, null, 2)}\n`
        )
        console.log(
          `[perf] ${scene.file} run ${String(allRuns.length)}: import=${formatSec(metrics.importMs)}s heap=${formatMb(metrics.heapBytes)}MB firstFrame=${metrics.firstFrameMs.toFixed(0)}ms fpsIdle=${metrics.fpsIdleAvg.toFixed(1)}/${metrics.fpsIdleP1.toFixed(1)} fpsOrbit=${metrics.fpsOrbitAvg.toFixed(1)}/${metrics.fpsOrbitP1.toFixed(1)}`
        )
      }

      const finalReport = await readExistingReport(scene.file)
      const median = finalReport?.median ?? medianMetrics([])
      const runCount = finalReport?.runs.length ?? 0
      console.log(
        `[perf] ${scene.file} МЕДИАНА (${String(runCount)} прогонов): import=${formatSec(median.importMs)}s heap=${formatMb(median.heapBytes)}MB firstFrame=${median.firstFrameMs.toFixed(0)}ms fpsIdle=${median.fpsIdleAvg.toFixed(1)}/${median.fpsIdleP1.toFixed(1)} fpsOrbit=${median.fpsOrbitAvg.toFixed(1)}/${median.fpsOrbitP1.toFixed(1)}`
      )
    })
  }

  test.afterAll(async () => {
    // Сводный отчёт по всем накопленным сценам: tmp/perf-results/<timestamp>.json
    const files: SceneReport[] = []
    for (const scene of SCENES) {
      const report = await readExistingReport(scene.file)
      if (report !== null) {
        files.push(report)
      }
    }
    if (files.length === 0) {
      return
    }
    const benchmark: BenchmarkReport = {
      startedAt: new Date().toISOString(),
      viewport: VIEWPORT,
      userAgent,
      files,
    }
    const target = resolve(RESULTS_DIR, `${reportTimestamp}.json`)
    await writeFile(target, `${JSON.stringify(benchmark, null, 2)}\n`)
    console.log(`[perf] сводный отчёт: ${target}`)
    console.log(
      '[perf] файл | импорт, с | heap, МБ | 1-й кадр, мс | FPS idle avg/p1 | FPS orbit avg/p1'
    )
    for (const report of files) {
      const median = report.median
      console.log(
        `[perf] ${report.file} | ${formatSec(median.importMs)} | ${formatMb(median.heapBytes)} | ${median.firstFrameMs.toFixed(0)} | ${median.fpsIdleAvg.toFixed(1)}/${median.fpsIdleP1.toFixed(1)} | ${median.fpsOrbitAvg.toFixed(1)}/${median.fpsOrbitP1.toFixed(1)}`
      )
    }
  })
})
