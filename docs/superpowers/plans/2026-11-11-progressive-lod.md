# Progressive Refinement LOD Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Добавить для облаков больше 2M точек camera-dependent progressive refinement, ограниченный GPU LRU и точный CPU nearest-search без скрытого полного `THREE.Points`.

**Architecture:** WASM строит одно октри, сохраняет прежний overview и consuming-преобразованием формирует иерархию диапазонов в одном переупорядоченном `positions`. Viewer выбирает front узлов по frustum и screen-space размеру, атомарно переключает чанки через active/pending cache; nearest-search обходит полные диапазоны тех же узлов. Поставка идёт тремя последовательными PR на одной ветке `116-progressive-lod`.

**Tech Stack:** Rust, wasm-bindgen, wasm-pack, TypeScript strict, React 19, Three.js, Zustand, Vitest, Playwright, pnpm, Cargo.

## Global Constraints

- Исходная спека: `docs/superpowers/specs/2026-11-06-progressive-lod-design.md`; она одобрена, отклонения согласовываются с пользователем до реализации.
- Перед реализацией создать изолированный worktree через `superpowers:using-git-worktrees`: `.worktrees/116-progressive-lod`, ветка `116-progressive-lod` от свежего `main`.
- Одна ветка и три последовательных PR; следующий PR начинается после merge предыдущего и rebase на свежий `main`. Merge — только по отдельной явной команде пользователя при зелёном CI и закрытых Critical/Important.
- PR 1 и PR 2 содержат `Part of #116`; PR 3 содержит `Closes #116`. Перед каждым PR: `corepack pnpm -F wasm build && corepack pnpm agent:check && corepack pnpm test:e2e`.
- Парсинг, октри и render-выборка — только в Rust/WASM. В JS запрещены децимация облака, Potree и новые зависимости.
- FSD: `widgets → features → entities → shared`; `fetch()` вне разрешённого API-слоя не добавлять.
- TypeScript: no `any`, no non-null assertion `!`, `noUncheckedIndexedAccess` и `exactOptionalPropertyTypes` не ослаблять.
- Rust: no `unwrap()`/`expect()` в прод-коде; в тестовых модулях сохранить `#![allow(clippy::unwrap_used, clippy::expect_used)]`; clippy без warnings и `cargo fmt` обязательны.
- `POINT_CLOUD_RENDER_POINT_BUDGET = 2_000_000`, `POINT_CLOUD_LOD_CACHE_POINT_BUDGET = 4_000_000`, `LOD_NODE_SAMPLE_CAP = 4096`, `LOD_SCREEN_ERROR_PX = 16`, `MAX_DEPTH = 10`, `LEAF_POINT_THRESHOLD = 512`.
- Для больших сцен одновременно существует не более двух полных копий `positions` суммарно в Rust и JS; zero-copy view в WASM memory и `mem::forget` запрещены.
- Overview остаётся первым кадром и fallback. Активный render ≤ 2M по `renderPointCount`, GPU cache ≤ 4M; active/pending не вытесняются.
- Малые сцены и старые mocks/producers без `lodNodes` сохраняют прежнее поведение. Поведение кубоидов, TransformControls, tap/drag, импорта и отмены не меняется.
- Тексты UI и пользовательские ошибки — на русском. Новые perf-поля не являются CI gate; большие сцены в общий e2e CI не добавлять.
- Коммиты: `#116 <что сделано>` на английском; docs-only коммиты вне issue используют `docs:`. В каждом коммите проверять `git diff --check` и не включать `demo-screenshots/`, `tmp/`, `packages/wasm/pkg/` или чужие изменения.

---

## File Map

### PR 1 — WASM, контракт и измерительный baseline

- `packages/wasm/src/overview.rs` — прежний overview и возврат построенного октри без повторного дерева.
- `packages/wasm/src/lod.rs` — single-octant refinement, consuming-выборка, render-префиксы, lossless reorder и плоские `LodNode`.
- `packages/wasm/src/lib.rs` — порядок освобождения памяти и JS-owned граница.
- `packages/wasm/index.d.ts`, `packages/web/src/entities/point-cloud/model/types.ts`, `packages/web/src/entities/point-cloud/index.ts` — синхронный тип `PointCloudLodNode`.
- `packages/web/src/shared/wasm/{worker-protocol.ts,wasm-module.ts,point-cloud-parser.worker.ts,point-cloud-parser.ts}` — контракт, transfer двух буферов и diagnostics.
- `packages/web/src/shared/wasm/parse-memory-diagnostics.ts` — nullable WASM/worker memory probes.
- `packages/web/src/shared/perf/point-cloud-perf-debug.ts` — dev-only read-only snapshot parser/viewer метрик.
- `packages/web/src/shared/perf/perf-report.ts` — schema v2, nullable median и строгая проверка сохранённых отчётов.
- `packages/web/e2e/perf.spec.ts`, `packages/web/scripts/generate-perf-scenes.mjs` — изолированные результаты, zoom/render/GPU метрики и dense-cluster сцена.
- `packages/web/src/features/import-point-cloud/model/use-point-cloud-file-import.ts` — legacy pass-through `lodNodes`.
- `docs/adr.md` — ADR-029.

### PR 2 — Progressive renderer

- `packages/shared/src/constants.ts` — render/cache бюджеты.
- `packages/web/src/widgets/point-cloud-viewer/lib/select-lod-nodes.ts` — чистый детерминированный выбор front.
- `packages/web/src/widgets/point-cloud-viewer/lib/create-lod-chunk.ts` — `THREE.Points` из render-префикса, единый Z-range и point size.
- `packages/web/src/widgets/point-cloud-viewer/lib/build-vertex-colors-from-z.ts` — необязательный внешний Z-range.
- `packages/web/src/widgets/point-cloud-viewer/lib/lod-chunk-cache.ts` — active/pending/inactive, atomic commit/rollback, LRU и dispose.
- `packages/web/src/widgets/point-cloud-viewer/lib/point-cloud-lod-controller.ts` — первый overview-кадр, throttle/trailing, resize и cleanup.
- `packages/web/src/widgets/point-cloud-viewer/lib/build-lod-view.ts`, `ui/point-cloud-viewer.tsx` — выбор progressive/legacy/full пути; full-pick пока сохраняется.

### PR 3 — Nearest-search и завершение

- `packages/web/src/widgets/point-cloud-viewer/lib/nearest-point-on-ray.ts` — полный CPU nearest-search с Three.js-семантикой.
- `packages/web/src/widgets/point-cloud-viewer/ui/point-cloud-viewer.tsx` — измерение через nearest-search на новом пути; скрытый объект только для legacy.
- `packages/web/e2e/perf.spec.ts`, `docs/perf-benchmark.md` — финальные after-замеры и сравнение с собственным baseline.
- `packages/wasm/AGENTS.md`, `packages/web/AGENTS.md`, `AGENTS.md` — фактическая архитектура и завершение M7 после PR 3.

---

### Task 1: Nullable memory diagnostics и dev-only perf snapshot

**Files:**

- Create: `packages/web/src/shared/wasm/parse-memory-diagnostics.ts`
- Create: `packages/web/src/shared/wasm/parse-memory-diagnostics.test.ts`
- Create: `packages/web/src/shared/wasm/wasm-module.test.ts`
- Create: `packages/web/src/shared/perf/point-cloud-perf-debug.ts`
- Create: `packages/web/src/shared/perf/point-cloud-perf-debug.test.ts`
- Modify: `packages/web/src/shared/wasm/worker-protocol.ts`
- Modify: `packages/web/src/shared/wasm/wasm-module.ts`
- Modify: `packages/web/src/shared/wasm/point-cloud-parser.worker.ts`
- Modify: `packages/web/src/shared/wasm/point-cloud-parser.ts`
- Modify: `packages/web/src/shared/wasm/point-cloud-parser.worker.test.ts`
- Modify: `packages/web/src/shared/wasm/point-cloud-parser.test.ts`
- Modify: `packages/web/src/widgets/point-cloud-viewer/ui/point-cloud-viewer.tsx`

**Interfaces:**

- Consumes: текущий `PointCloudScene`, `InitOutput.memory` из wasm-pack и текущий один visible `THREE.Points`.
- Produces: `ParseMemoryDiagnostics`, `wasmMemoryBytes(): number | null`, `getLastParseMemoryDiagnostics()`, `PointCloudPerfDebug.getSnapshot()`, `publishPointCloudViewerMetrics(metrics | null)`.

- [ ] **Step 1: Write failing tests for memory probes and legacy messages**

```ts
// packages/web/src/shared/wasm/parse-memory-diagnostics.test.ts
import { describe, expect, it, vi } from "vitest";
import { readWorkerHeapBytes } from "./parse-memory-diagnostics";

describe("readWorkerHeapBytes", () => {
  it("возвращает null без performance.memory, а не ложный ноль", () => {
    vi.stubGlobal("performance", {});
    expect(readWorkerHeapBytes()).toBeNull();
    vi.unstubAllGlobals();
  });

  it("читает использованный heap при наличии API", () => {
    vi.stubGlobal("performance", { memory: { usedJSHeapSize: 12345 } });
    expect(readWorkerHeapBytes()).toBe(12345);
    vi.unstubAllGlobals();
  });
});
```

Добавить worker-тест: mock init возвращает `{ memory: new WebAssembly.Memory({ initial: 1 }) }`, mock `performance.memory` отсутствует. Ожидать `wasmBytesBeforeRead/AfterRead/AfterParse = 65536`, оба heap-поля `null`, result с `lodNodes` и ровно два transfer buffer. Отдельный facade-тест эмитит legacy result без `memoryDiagnostics` и ожидает `getLastParseMemoryDiagnostics() === null`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `corepack pnpm -F web exec vitest run src/shared/wasm/parse-memory-diagnostics.test.ts src/shared/wasm/point-cloud-parser.worker.test.ts src/shared/wasm/point-cloud-parser.test.ts`
Expected: FAIL: модуль `parse-memory-diagnostics` и diagnostics отсутствуют.

- [ ] **Step 3: Add exact diagnostics and debug contracts**

```ts
// worker-protocol.ts
import type { PointCloudFormat, PointCloudLodNode } from '@/entities/point-cloud'

export interface ParseMemoryDiagnostics {
  wasmBytesBeforeRead: number | null
  wasmBytesAfterRead: number | null
  wasmBytesAfterParse: number | null
  workerHeapBytesAfterRead: number | null
  workerHeapBytesAfterParse: number | null
}

// В result-вариант добавить:
lodNodes?: PointCloudLodNode[]
memoryDiagnostics?: ParseMemoryDiagnostics
```

`PointCloudLodNode` пока объявить в `entities/point-cloud/model/types.ts` полностью по спеке и экспортировать из barrel; это типовая часть, функционального LOD ещё нет.

```ts
// parse-memory-diagnostics.ts
export function readWorkerHeapBytes(): number | null {
  const perf = performance as Performance & {
    memory?: { usedJSHeapSize?: number };
  };
  return typeof perf.memory?.usedJSHeapSize === "number"
    ? perf.memory.usedJSHeapSize
    : null;
}
```

```ts
// point-cloud-perf-debug.ts
import type { ParseMemoryDiagnostics } from "../wasm/worker-protocol";

export interface PointCloudViewerPerfMetrics {
  renderedPointCount: number;
  visibleChunkCount: number;
  gpuChunkBytes: number;
}

export interface PointCloudPerfSnapshot {
  parseMemory: ParseMemoryDiagnostics | null;
  viewer: PointCloudViewerPerfMetrics | null;
}

export interface PointCloudPerfDebug {
  getSnapshot: () => PointCloudPerfSnapshot;
}

declare global {
  interface Window {
    __PCA_PERF__?: PointCloudPerfDebug;
  }
}

let parseMemory: ParseMemoryDiagnostics | null = null;
let viewer: PointCloudViewerPerfMetrics | null = null;

export function publishParseMemoryDiagnostics(
  value: ParseMemoryDiagnostics | null,
): void {
  if (import.meta.env.DEV) parseMemory = value;
}

export function publishPointCloudViewerMetrics(
  value: PointCloudViewerPerfMetrics | null,
): void {
  if (import.meta.env.DEV) viewer = value;
}

if (import.meta.env.DEV) {
  const debug: PointCloudPerfDebug = Object.freeze({
    getSnapshot: () => ({
      parseMemory: parseMemory === null ? null : { ...parseMemory },
      viewer: viewer === null ? null : { ...viewer },
    }),
  });
  Object.defineProperty(window, "__PCA_PERF__", {
    value: debug,
    configurable: true,
  });
}
```

- [ ] **Step 4: Preserve WASM memory and publish worker/facade diagnostics**

В `wasm-module.ts` типизировать init как `Promise<{ memory?: WebAssembly.Memory }>`; после await сохранить `initOutput.memory ?? null` и вернуть `wasmMemoryBytes: () => wasmMemory?.buffer.byteLength ?? null` вместе с `parse_point_cloud`. Не обращаться к generated `pkg` типам из кода.

Worker измеряет WASM сразу после `getWasmModule`, после чтения файла и сразу после `parse_point_cloud`; heap — через probe в тех же двух точках после чтения/парсинга. Result включает `memoryDiagnostics`, `lodNodes: scene.lodNodes` только когда поле существует, transfer остаётся `[scene.positions.buffer, scene.overviewPositions.buffer]`.

Facade хранит последнее diagnostics отдельно от `PointCloudScene`:

```ts
let lastParseMemoryDiagnostics: ParseMemoryDiagnostics | null = null;

export function getLastParseMemoryDiagnostics(): ParseMemoryDiagnostics | null {
  return lastParseMemoryDiagnostics === null
    ? null
    : { ...lastParseMemoryDiagnostics };
}
```

В `handleWorkerMessage.result`: присвоить `message.memoryDiagnostics ?? null`, затем `publishParseMemoryDiagnostics(lastParseMemoryDiagnostics)` и resolve сцену без diagnostics. В начале каждого импорта и при terminate сбрасывать/publish `null`, чтобы новая сцена не читала метрики предыдущей.

- [ ] **Step 5: Publish baseline viewer metrics without changing rendering**

В текущем viewer после создания `geometry` и `colors` вычислить фактические байты атрибутов; после каждого `renderer.render` опубликовать один visible chunk. Скрытый pick не учитывать.

```ts
publishPointCloudViewerMetrics({
  renderedPointCount: geometry.getAttribute("position").count,
  visibleChunkCount: 1,
  gpuChunkBytes: positions.byteLength + colors.byteLength,
});
```

В cleanup вызвать `publishPointCloudViewerMetrics(null)`. Никаких React state на кадр не добавлять.

- [ ] **Step 6: Run focused tests and production dead-code check**

Run: `corepack pnpm -F web exec vitest run src/shared/wasm src/shared/perf`
Expected: PASS, включая прежние отмену/fallback и coverage thresholds `shared/wasm`.

Run: `corepack pnpm -F web build && ! grep -R '__PCA_PERF__' dist/`
Expected: сборка PASS; grep не находит глобальный debug-интерфейс в production bundle.

- [ ] **Step 7: Commit instrumentation**

```bash
git diff --check
git add packages/web/src packages/wasm/index.d.ts
git commit -m "#116 add nullable parse and viewer perf diagnostics"
```

---

### Task 2: Perf schema v2, изоляция результатов и dense-cluster генератор

**Files:**

- Create: `packages/web/src/shared/perf/perf-report.ts`
- Create: `packages/web/src/shared/perf/perf-report.test.ts`
- Modify: `packages/web/e2e/perf.spec.ts`
- Modify: `packages/web/scripts/generate-perf-scenes.mjs`

**Interfaces:**

- Consumes: `PointCloudPerfSnapshot` из Task 1.
- Produces: `PERF_SCHEMA_VERSION = 2`, `SceneReport`, `RunMetrics`, `parseSceneReport(value, expected)`, `medianMetrics(runs)`, путь `tmp/perf-results/<label>/<commit>/<scene>.json`.

- [ ] **Step 1: Write failing report validation tests**

```ts
// perf-report.test.ts
import { describe, expect, it } from "vitest";
import {
  medianOfNullable,
  parseSceneReport,
  PERF_SCHEMA_VERSION,
} from "./perf-report";

const expected = {
  label: "before-lod",
  commit: "abc123",
  file: "scene-10m.ply",
  points: 10_000_000,
};

describe("perf report v2", () => {
  it("не принимает latest, другой label/commit или нули вместо nullable", () => {
    expect(() => parseSceneReport({}, expected)).toThrow("schemaVersion");
    const valid = {
      schemaVersion: PERF_SCHEMA_VERSION,
      ...expected,
      runs: [],
      median: null,
    };
    expect(parseSceneReport(valid, expected)).toEqual(valid);
    expect(() =>
      parseSceneReport({ ...valid, label: "after-lod" }, expected),
    ).toThrow("label");
    expect(() =>
      parseSceneReport({ ...valid, commit: "def456" }, expected),
    ).toThrow("commit");
  });

  it("медиана nullable не заменяет отсутствующие данные нулём", () => {
    expect(medianOfNullable([null, null])).toBeNull();
    expect(medianOfNullable([3, 1, 2])).toBe(2);
    expect(medianOfNullable([1, null, 3])).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `corepack pnpm -F web exec vitest run src/shared/perf/perf-report.test.ts`
Expected: FAIL: `perf-report.ts` отсутствует.

- [ ] **Step 3: Implement strict schema and nullable metrics**

Определить `RunMetrics` со всеми прежними числовыми полями плюс `fpsZoomAvg`, `fpsZoomP1`, `renderedPointCount`, `visibleChunkCount`, `gpuChunkBytes`, пятью diagnostics и `heapBytes: number | null`. Новые числовые render/FPS поля обязательны; отсутствующие browser memory значения — только `null`.

`SceneReport` содержит `schemaVersion: 2`, `label`, `commit`, `file`, `points`, `runs`, `median: RunMetrics | null`. `parseSceneReport` принимает `unknown`, проверяет record без `as SceneReport`, точное совпадение schema/label/commit/file/points, массив runs и обязательный состав каждого run. Несовпадение — `Error` с именем поля. `medianOfNullable` возвращает `null`, если любой вход `null`; `medianMetrics([])` возвращает `null`.

```ts
export function medianOfNullable(
  values: readonly (number | null)[],
): number | null {
  if (values.some((value) => value === null)) return null;
  const numbers = values.filter((value): value is number => value !== null);
  if (numbers.length === 0) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle];
  if (upper === undefined) return null;
  if (sorted.length % 2 === 1) return upper;
  const lower = sorted[middle - 1];
  return lower === undefined ? null : (lower + upper) / 2;
}
```

- [ ] **Step 4: Isolate PERF output and measure zoom/GPU metrics**

В `perf.spec.ts` требовать непустые `PERF_LABEL` и `PERF_COMMIT` только при `PERF=1`; `RESULTS_DIR = tmp/perf-results/<label>/<commit>`. Удалить `latest` и summary вне label/commit. `readExistingReport` вызывает строгий `parseSceneReport`.

Добавить `scene-cluster-5m.ply` в `SCENES`. После orbit выполнить 8 равномерных wheel-step к центру canvas в течение 3 секунд и собрать `fpsZoomAvg/P1`. После zoom прочитать `window.__PCA_PERF__?.getSnapshot()`; отсутствие debug — ошибка perf-теста, не нулевые метрики. `heapBytes` использовать `?? null`.

- [ ] **Step 5: Add deterministic 4M cluster + 1M surroundings**

В генератор добавить независимый seed `LCG_SEED ^ 0xc1057e` и binary PLY writer: первые 4_000_000 точек `(rng() - 0.5, rng() - 0.5, rng() - 0.5)`, затем 1_000_000 точек решётки `100 × 100 × 100` с координатами `ix * 1000`, `iy * 1000`, `iz * 1000`. Порядок решётки — вложенные `ix/iy/iz`, тот же chunk buffer 1M точек. Существующие генераторы и seed не менять.

```js
const SCENES = [
  { file: "scene-1m.pcd", format: "pcd", points: 1_000_000 },
  { file: "scene-5m.pcd", format: "pcd", points: 5_000_000 },
  { file: "scene-10m.pcd", format: "pcd", points: 10_000_000 },
  { file: "scene-5m.ply", format: "ply", points: 5_000_000 },
  { file: "scene-10m.ply", format: "ply", points: 10_000_000 },
  { file: "scene-20m.ply", format: "ply", points: 20_000_000 },
  { file: "scene-cluster-5m.ply", format: "cluster", points: 5_000_000 },
];
```

Добавить ветку `scene.format === 'cluster'` к новому writer; `--if-missing` должен сгенерировать только отсутствующую cluster-сцену.

- [ ] **Step 6: Verify report tests, typecheck and deterministic cluster**

Run: `corepack pnpm -F web exec vitest run src/shared/perf && corepack pnpm -F web typecheck`
Expected: PASS.

Run: `corepack pnpm -F web exec node scripts/generate-perf-scenes.mjs --if-missing && shasum -a 256 tmp/perf-scenes/scene-cluster-5m.ply`
Expected: cluster создан; повторная явная генерация cluster даёт тот же SHA-256, размер файла `60_000_121` байт для 5M binary XYZ и текущего 121-байтового header.

- [ ] **Step 7: Commit perf harness**

```bash
git diff --check
git add packages/web/e2e/perf.spec.ts packages/web/scripts/generate-perf-scenes.mjs packages/web/src/shared/perf
git commit -m "#116 isolate perf reports and add dense cluster scene"
```

---

### Task 3: Снять instrumentation-only baseline до функциональных изменений

**Files:**

- Read: `packages/web/e2e/perf.spec.ts`
- Read: `tmp/perf-results/before-lod/<commit>/scene-10m.pcd.json`
- Read: `tmp/perf-results/before-lod/<commit>/scene-10m.ply.json`
- Read: `tmp/perf-results/before-lod/<commit>/scene-20m.ply.json`
- Read: `tmp/perf-results/before-lod/<commit>/scene-cluster-5m.ply.json`

**Interfaces:**

- Consumes: Tasks 1–2, текущее overview + hidden full-pick поведение.
- Produces: три валидных run на каждую обязательную сцену; результаты остаются gitignored.

- [ ] **Step 1: Record exact baseline commit and confirm no functional LOD changes**

Run: `BASE_COMMIT=$(git rev-parse --short HEAD) && git diff --exit-code && git diff --cached --exit-code && echo "$BASE_COMMIT"`
Expected: чистый diff; `lodNodes` только тип/пустое поле, viewer всё ещё использует один overview и скрытый full-pick.

- [ ] **Step 2: Generate scenes and run baseline on an idle machine**

Закрыть лишнюю нагрузку. Использовать выделенные порты 5174/8095 и реальный commit из Step 1:

```bash
corepack pnpm -F wasm build
corepack pnpm -F web perf:scenes --if-missing
PERF=1 PERF_RUNS=3 PERF_LABEL=before-lod PERF_COMMIT="$BASE_COMMIT" E2E_PORT=5174 E2E_API_PORT=8095 corepack pnpm -F web exec playwright test e2e/perf.spec.ts
```

Expected: PASS; для `scene-10m.pcd`, `scene-10m.ply`, `scene-20m.ply`, `scene-cluster-5m.ply` по 3 runs. Мелкие сцены допускаются тем же прогоном, но не заменяют обязательные четыре.

- [ ] **Step 3: Validate baseline artifacts**

Run: `corepack pnpm -F web exec vitest run src/shared/perf/perf-report.test.ts && git status --short`
Expected: PASS; `tmp/` отсутствует в status. В каждом JSON вручную подтвердить schema 2, label/commit, 3 runs, `visibleChunkCount = 1`, `renderedPointCount ≤ 2M` для больших сцен, GPU bytes без hidden pick и diagnostics без нулей-заглушек. Не копировать исторические строки #111.

---

### Task 4: Вернуть октри из overview без изменения выборки

**Files:**

- Modify: `packages/wasm/src/overview.rs`
- Modify: `packages/wasm/src/lib.rs`
- Test: `packages/wasm/src/overview.rs`

**Interfaces:**

- Consumes: текущие `subdivide`, waterfilling, extrema и `build_overview_positions_with_budget`.
- Produces: `pub(crate) OverviewBuild { overview_positions: Vec<f32>, root: Option<OctreeNode> }` и `build_overview_with_budget`; прежний wrapper сохраняет сигнатуру для старых тестов.

- [ ] **Step 1: Add failing structural test**

```rust
#[test]
fn overview_build_returns_tree_without_changing_positions() {
    let positions = lcg_scene(50_000);
    let built = build_overview_with_budget(&positions, 1_000);
    assert!(built.root.is_some());
    assert!(!built.overview_positions.is_empty());
    assert_eq!(
        built.overview_positions,
        build_overview_positions_with_budget(&positions, 1_000)
    );

    let small = lcg_scene(100);
    let small_build = build_overview_with_budget(&small, 100);
    assert!(small_build.root.is_none());
    assert!(small_build.overview_positions.is_empty());
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cargo test -p pca-wasm overview::tests::overview_build_returns_tree_without_changing_positions -- --exact`
Expected: FAIL: `OverviewBuild` отсутствует.

- [ ] **Step 3: Extract OverviewBuild without changing sampling**

Применить точечный diff к существующей функции; строки построения bbox, октри, квот, waterfilling и extrema между этими изменениями остаются байт-в-байт теми же:

```diff
+pub(crate) struct OverviewBuild {
+    pub overview_positions: Vec<f32>,
+    pub root: Option<OctreeNode>,
+}
+
-fn build_overview_positions_with_budget(positions: &[f32], budget: usize) -> Vec<f32> {
+pub(crate) fn build_overview_with_budget(positions: &[f32], budget: usize) -> OverviewBuild {
     let point_count = positions.len() / 3;
     if point_count <= budget || budget == 0 {
-        return Vec::new();
+        return OverviewBuild { overview_positions: Vec::new(), root: None };
     }
@@
-    overview
+    OverviewBuild { overview_positions: overview, root: Some(root) }
 }
+
+fn build_overview_positions_with_budget(positions: &[f32], budget: usize) -> Vec<f32> {
+    build_overview_with_budget(positions, budget).overview_positions
+}
```

Прежний публичный `build_overview_positions` продолжает вызывать wrapper с `POINT_CLOUD_OVERVIEW_POINT_BUDGET`. Поля `OctreeNode.center`, `half_size`, `indices`, `children` и сам тип сделать `pub(crate)` для `lod.rs`; метод `volume` остаётся приватным в `overview.rs`.

- [ ] **Step 4: Run all existing overview tests**

Run: `cargo test -p pca-wasm overview::tests`
Expected: PASS, включая waterfilling, bbox, extrema, deterministic и degenerate тесты без изменения ожиданий.

- [ ] **Step 5: Commit extraction**

```bash
cargo fmt --all
git diff --check
git add packages/wasm/src/overview.rs packages/wasm/src/lib.rs
git commit -m "#116 retain overview octree for hierarchical lod"
```

---

### Task 5: Consuming hierarchy, single-octant refinement и lossless reorder

**Files:**

- Create: `packages/wasm/src/lod.rs`
- Modify: `packages/wasm/src/overview.rs`
- Modify: `packages/wasm/src/lib.rs`
- Test: `packages/wasm/src/lod.rs`

**Interfaces:**

- Consumes: `OverviewBuild.root`, общие `subdivide`, `child_bounds`, `MAX_DEPTH`, `LEAF_POINT_THRESHOLD`, `MIN_HALF_SIZE`.
- Produces:

```rust
pub const LOD_NODE_SAMPLE_CAP: usize = 4096;

pub struct LodNode {
    pub center: [f32; 3],
    pub half_size: f32,
    pub offset: usize,
    pub point_count: usize,
    pub render_point_count: usize,
    pub subtree_point_count: usize,
    pub children: Vec<usize>,
}

pub struct LodBuild {
    pub positions: Vec<f32>,
    pub nodes: Vec<LodNode>,
}

pub(crate) fn build_lod(positions: Vec<f32>, root: OctreeNode) -> LodBuild;
```

- [ ] **Step 1: Write failing invariant and degeneracy tests**

Создать маленькие тестовые budget/cap, чтобы не выделять 2M точек. Тесты обязаны проверить:

1. Coordinate multiset до/после совпадает; сортировка по `(x.to_bits(), y.to_bits(), z.to_bits())`.
2. Pre-order ranges не пересекаются, покрывают каждую точку один раз; `offset + point_count` в пределах буфера, `1 ≤ render_point_count ≤ point_count`.
3. `subtree_point_count = point_count + sum(child.subtree_point_count)`, дети валидны, bbox содержит поддерево, внутренний узел имеет ≤ 4096 собственных точек.
4. Невырожденная single-octant цепочка получает детей глубже раннего overview-стопа; совпадающие координаты завершаются терминалом; MAX_DEPTH и `MIN_HALF_SIZE` не зацикливаются.
5. Для искусственного terminal cap 8 из 20 точек префикс содержит ranks `k * 20 / 8`, весь диапазон сохраняет multiset, повторный build байт-в-байт детерминирован.

Общий helper теста сортирует координатные тройки, а не исходные индексы — reorder намеренно меняет индексы.

- [ ] **Step 2: Run tests to verify they fail**

Run: `cargo test -p pca-wasm lod::tests`
Expected: FAIL: `lod.rs` отсутствует.

- [ ] **Step 3: Add LOD-only single-octant subdivision**

Добавить четвёртый параметр `refine_single_octant: bool` в существующий `subdivide` и пробросить его в рекурсивные вызовы. Overview вызывает `subdivide(&mut root, positions, 0, false)`. LOD second pass вызывает `refine_early_terminals(&mut root, positions, 0)` только после готового overview:

```rust
pub(crate) fn refine_early_terminals(node: &mut OctreeNode, positions: &[f32], depth: u32) {
    if node.children.is_some() {
        if let Some(children) = node.children.as_mut() {
            for child in children.iter_mut() {
                refine_early_terminals(child, positions, depth + 1);
            }
        }
        return;
    }
    subdivide(node, positions, depth, true);
}
```

В блоке `non_empty <= 1` сохранить прежний immediate return только для `false`. Для `true` до `drop(node_indices)` проверить `all_coordinates_equal`, `node.half_size <= MIN_HALF_SIZE` и что хотя бы один child отличается от parent center/half в f32. Любой стоп возвращает `node.indices = node_indices`; `depth >= MAX_DEPTH` и `len <= LEAF_POINT_THRESHOLD` остаются ранними стопами в начале функции. Новый helper сравнения использует биты f32, чтобы совпадающие координаты были явным стопом:

```rust
fn all_coordinates_equal(indices: &[u32], positions: &[f32]) -> bool {
    let Some(first) = indices.first().and_then(|index| {
        let base = *index as usize * 3;
        positions.get(base..base + 3)
    }) else {
        return true;
    };
    indices.iter().all(|index| {
        let base = *index as usize * 3;
        positions.get(base..base + 3).is_some_and(|point| {
            point.iter().zip(first.iter()).all(|(a, b)| a.to_bits() == b.to_bits())
        })
    })
}
```

- [ ] **Step 4: Implement logical-concatenation consuming sample**

```rust
struct ConvertedNode {
    center: [f32; 3],
    half_size: f32,
    owned_indices: Vec<u32>,
    render_point_count: usize,
    subtree_point_count: usize,
    children: Vec<ConvertedNode>,
}

fn take_uniform_sample(
    node: &mut OctreeNode,
    total: usize,
    quota: usize,
    leaf_start: &mut usize,
    owned: &mut Vec<u32>,
) {
    if let Some(children) = node.children.as_mut() {
        for child in children.iter_mut() {
            take_uniform_sample(child, total, quota, leaf_start, owned);
        }
        return;
    }

    let len = node.indices.len();
    let mut write_index = 0usize;
    let mut selected = 0usize;
    for read_index in 0..len {
        let global_rank = *leaf_start + read_index;
        let target_rank = if selected < quota {
            (selected as u64 * total as u64 / quota as u64) as usize
        } else {
            usize::MAX
        };
        let point_index = node.indices[read_index];
        if global_rank == target_rank {
            owned.push(point_index);
            selected += 1;
        } else {
            node.indices[write_index] = point_index;
            write_index += 1;
        }
    }
    node.indices.truncate(write_index);
    *leaf_start += len;
}
```

`subtree_len` рекурсивно суммирует remaining leaf lengths. `convert_node` для internal узла вызывает `take_uniform_sample` с quota `min(LOD_NODE_SAMPLE_CAP, subtree_len)` и `leaf_start = 0`, затем рекурсивно convert детей и удаляет пустые. Terminal забирает `std::mem::take(&mut node.indices)`. Умножение ranks только `u64`, как выше: на wasm32 `usize` 32-bit.

Для oversized terminal переупорядочить owned indices без positions-копии:

```rust
fn prepare_render_prefix(indices: Vec<u32>, render_budget: usize) -> (Vec<u32>, usize) {
    let len = indices.len();
    if len <= render_budget {
        return (indices, len);
    }
    let mut reordered = Vec::with_capacity(len);
    let mut remaining = Vec::with_capacity(len - render_budget);
    let mut selected = 0usize;
    for (rank, point_index) in indices.into_iter().enumerate() {
        let target_rank = if selected < render_budget {
            (selected as u64 * len as u64 / render_budget as u64) as usize
        } else {
            usize::MAX
        };
        if rank == target_rank {
            reordered.push(point_index);
            selected += 1;
        } else {
            remaining.push(point_index);
        }
    }
    reordered.extend(remaining);
    (reordered, render_budget)
}
```

Production `build_lod` передаёт `POINT_CLOUD_OVERVIEW_POINT_BUDGET`; внутренняя тестовая функция принимает меньший budget. Это временный index Vec размера terminal, не owner array всего дерева и не дополнительный positions ArrayBuffer.

- [ ] **Step 5: Flatten pre-order and release old allocations before returning**

```rust
fn flatten_node(
    node: &mut ConvertedNode,
    source: &[f32],
    reordered: &mut Vec<f32>,
    nodes: &mut Vec<LodNode>,
) -> usize {
    let node_index = nodes.len();
    let offset = reordered.len() / 3;
    nodes.push(LodNode {
        center: node.center,
        half_size: node.half_size,
        offset,
        point_count: node.owned_indices.len(),
        render_point_count: node.render_point_count,
        subtree_point_count: node.subtree_point_count,
        children: Vec::new(),
    });
    for point_index in node.owned_indices.drain(..) {
        let base = point_index as usize * 3;
        if let Some(point) = source.get(base..base + 3) {
            reordered.extend_from_slice(point);
        }
    }
    let mut child_indices = Vec::with_capacity(node.children.len());
    for child in &mut node.children {
        child_indices.push(flatten_node(child, source, reordered, nodes));
    }
    if let Some(flat) = nodes.get_mut(node_index) {
        flat.children = child_indices;
    }
    node_index
}
```

`build_lod(positions: Vec<f32>, root: OctreeNode)` выполняет refinement, conversion и flatten, затем возвращает `LodBuild { positions: reordered, nodes }`; исходный Vec и converted/index trees dropped до возврата. В `parse_point_cloud` JS-owned `Float32Array` создаётся только после возврата `build_lod`, поэтому исходная + reorder + JS тройная копия невозможна. Overview копируется отдельно после positions.

- [ ] **Step 6: Run Rust tests and clippy**

Run: `cargo test -p pca-wasm && cargo clippy -p pca-wasm --all-targets -- -D warnings`
Expected: PASS; существующие overview тесты не изменены, новые invariant/degenerate/prefix тесты зелёные.

- [ ] **Step 7: Commit hierarchy**

```bash
cargo fmt --all
git diff --check
git add packages/wasm/src/lod.rs packages/wasm/src/overview.rs packages/wasm/src/lib.rs
git commit -m "#116 build lossless hierarchical lod in wasm"
```

---

### Task 6: JS boundary, worker pass-through, ADR-029 и PR 1

**Files:**

- Modify: `packages/wasm/src/lib.rs`
- Modify: `packages/wasm/index.d.ts`
- Modify: `packages/web/src/entities/point-cloud/model/types.ts`
- Modify: `packages/web/src/entities/point-cloud/index.ts`
- Modify: `packages/web/src/shared/wasm/point-cloud-parser.worker.ts`
- Modify: `packages/web/src/shared/wasm/point-cloud-parser.ts`
- Modify: `packages/web/src/features/import-point-cloud/model/use-point-cloud-file-import.ts`
- Modify: `packages/web/src/features/import-point-cloud/model/use-point-cloud-file-import.test.tsx`
- Modify: `docs/adr.md`

**Interfaces:**

- Consumes: `LodBuild` и diagnostics предыдущих задач.
- Produces: JS `PointCloudScene.lodNodes?: PointCloudLodNode[]`; transfer ровно двух ArrayBuffer; полный legacy pass-through.

- [ ] **Step 1: Add failing legacy adapter and boundary tests**

В `use-point-cloud-file-import.test.tsx` mock scene содержит один `lodNodes[0]`; ожидать тот же объект в `onSceneParsed`. Worker/facade тесты проверяют structured-clone nodes, общий `positions.buffer` у subarray views и отсутствие третьего transfer. Rust boundary test использует небольшой helper сериализации узла и проверяет camelCase поля через `js_sys::Reflect` только под wasm-тестовой конфигурацией либо покрывает маппинг чистой Rust-структурой в native tests без новой зависимости.

- [ ] **Step 2: Run tests to verify they fail**

Run: `corepack pnpm -F web exec vitest run src/features/import-point-cloud/model/use-point-cloud-file-import.test.tsx src/shared/wasm`
Expected: FAIL: `lodNodes` теряется legacy-адаптером.

- [ ] **Step 3: Serialize nodes without serde and preserve memory order**

В `lib.rs` добавить `mod lod;`. Для каждого `LodNode` создать `js_sys::Object` и `js_sys::Array` для center/children; записать `center`, `halfSize`, `offset`, `pointCount`, `renderPointCount`, `subtreePointCount`, `children`. В scene всегда записывать массив: пустой для малых сцен. Сериализация nodes выполняется после `build_lod`; JS positions по-прежнему выделяется только после drop дерева/исходного Vec. `serde-wasm-bindgen` не добавлять.

- [ ] **Step 4: Synchronize TS contracts and adapter**

```ts
export interface PointCloudLodNode {
  center: [number, number, number];
  halfSize: number;
  offset: number;
  pointCount: number;
  renderPointCount: number;
  subtreePointCount: number;
  children: number[];
}

export interface PointCloudScene {
  format: PointCloudFormat;
  positions: Float32Array;
  overviewPositions: Float32Array;
  lodNodes?: PointCloudLodNode[];
}
```

Повторить экспорт в `packages/wasm/index.d.ts`. В worker/facade копировать optional поле без добавления `undefined` при exact optional types. В `usePointCloudFileImport` вернуть `...(scene.lodNodes === undefined ? {} : { lodNodes: scene.lodNodes })`.

- [ ] **Step 5: Add ADR-029 and verify PR 1 behavior**

Добавить ADR-029 со ссылкой на спеку: одно октри, consuming sample, pre-order reorder, render-префикс oversized только WASM, memory sequence, два transfer buffer, progressive renderer и nearest-search как следующие этапы. Не объявлять renderer/nearest уже реализованными.

Run: `corepack pnpm -F wasm build && corepack pnpm agent:check && corepack pnpm test:e2e`
Expected: PASS. Ручной smoke: малая сцена работает как раньше; большая сцена пока рендерит прежний overview и full-pick, но dev snapshot содержит diagnostics.

- [ ] **Step 6: Commit and open PR 1 without merging**

```bash
git diff --check
git add packages/wasm packages/web/src docs/adr.md
git commit -m "#116 expose hierarchical lod through worker contract"
git push -u origin 116-progressive-lod
```

Оформить PR через `gh`, body файлом, `Part of #116`, перечислить baseline path/commit и обязательные проверки. Прогнать reviewer + contract-checker по пользовательскому workflow, закрыть Critical/Important. Не мерджить без отдельной команды.

---

### Task 7: Чистый selectLodNodes с экранной формулой и бюджетом

**Files:**

- Modify: `packages/shared/src/constants.ts`
- Create: `packages/web/src/widgets/point-cloud-viewer/lib/select-lod-nodes.ts`
- Create: `packages/web/src/widgets/point-cloud-viewer/lib/select-lod-nodes.test.ts`

**Interfaces:**

- Consumes: `PointCloudLodNode` и `POINT_CLOUD_RENDER_POINT_BUDGET`.
- Produces:

```ts
export const LOD_SCREEN_ERROR_PX = 16;

export interface LodSelection {
  nodeIndices: number[];
  renderPointCount: number;
}

export function projectLodNodeSizePx(
  node: PointCloudLodNode,
  camera: THREE.PerspectiveCamera,
  viewportHeight: number,
): number;

export function selectLodNodes(options: {
  nodes: readonly PointCloudLodNode[];
  camera: THREE.PerspectiveCamera;
  frustum: THREE.Frustum;
  viewportHeight: number;
  budget?: number;
}): LodSelection;
```

- [ ] **Step 1: Write failing camera-space and refinement tests**

Создать дерево root с двумя детьми: root `renderPointCount = 100`, subtree 1000; дети по 500, bbox ±1. Камера 55°, viewport 800. Тесты:

1. `projectLodNodeSizePx` совпадает с `(2 * halfSize * height) / (2 * tan(fov / 2) * depth)`; depth использует `centerDepth - halfSize`.
2. Приближение выбирает детей и увеличивает detail, отдаление возвращает root; сумма ≤ budget.
3. Невидимый child не участвует; луч мимо root даёт пустой selection.
4. Недостаточный budget оставляет parent; deferred candidate пересматривается после отрицательной дельты другого refinement.
5. Равные sizePx дают порядок по возрастанию node index; near-plane, camera внутри bbox и terminal без детей не дают NaN/бесконечный цикл.
6. Single-octant synthetic chain выбирает глубокий узел, oversized terminal учитывается только `renderPointCount`.

Пример точного теста:

```ts
it("использует conservative camera-space depth", () => {
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld();
  const node = makeNode({ center: [0, 0, 0], halfSize: 2 });
  const centerDepth = 10;
  const expected =
    (4 * 800) / (2 * Math.tan(THREE.MathUtils.degToRad(55) / 2) * 8);
  expect(projectLodNodeSizePx(node, camera, 800)).toBeCloseTo(expected);
  expect(centerDepth - node.halfSize).toBe(8);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `corepack pnpm -F web exec vitest run src/widgets/point-cloud-viewer/lib/select-lod-nodes.test.ts`
Expected: FAIL: selection module отсутствует.

- [ ] **Step 3: Add budgets and exact projection**

```ts
// packages/shared/src/constants.ts
export const POINT_CLOUD_RENDER_POINT_BUDGET = 2_000_000;
export const POINT_CLOUD_LOD_CACHE_POINT_BUDGET = 4_000_000;
```

```ts
export function projectLodNodeSizePx(
  node: PointCloudLodNode,
  camera: THREE.PerspectiveCamera,
  viewportHeight: number,
): number {
  const center = new THREE.Vector3(...node.center).applyMatrix4(
    camera.matrixWorldInverse,
  );
  const centerDepth = -center.z;
  const depth = Math.max(centerDepth - node.halfSize, camera.near, 1e-6);
  return (
    (2 * node.halfSize * viewportHeight) /
    (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * depth)
  );
}
```

- [ ] **Step 4: Implement deterministic best-first front selection**

Создать Box3 полного узла для `frustum.intersectsBox`, не тестировать только center. Начать с root 0, если он видим. Candidate содержит node index и sizePx. Массив candidates сортируется как priority queue: `sizePx` по возрастанию, затем node index по убыванию, поэтому `pop()` берёт наибольший size и наименьший index при равенстве.

Refine только если `sizePx > 16` и есть видимые дети. Дельта = сумма render детей − render parent. Если `total + delta > budget`, candidate уходит в deferred. После каждой успешной замены deferred возвращаются в очередь; успешных замен не больше числа узлов, поэтому цикл конечен. Результат сортировать по node index для стабильного cache/debug.

```ts
interface Candidate {
  nodeIndex: number;
  sizePx: number;
}

function compareCandidates(a: Candidate, b: Candidate): number {
  return a.sizePx - b.sizePx || b.nodeIndex - a.nodeIndex;
}

function nodeBox(node: PointCloudLodNode): THREE.Box3 {
  const [x, y, z] = node.center;
  const extent = node.halfSize;
  return new THREE.Box3(
    new THREE.Vector3(x - extent, y - extent, z - extent),
    new THREE.Vector3(x + extent, y + extent, z + extent),
  );
}
```

Не разрешать root с `renderPointCount > budget`: вернуть пустой selection и признак ошибки в unit test через `renderPointCount = 0`; производственный WASM root ограничен 4096, поэтому это только defensive path.

- [ ] **Step 5: Run selection tests and typecheck**

Run: `corepack pnpm -F web exec vitest run src/widgets/point-cloud-viewer/lib/select-lod-nodes.test.ts && corepack pnpm -F web typecheck`
Expected: PASS, все результаты конечны и детерминированы.

- [ ] **Step 6: Commit selection**

```bash
git diff --check
git add packages/shared/src/constants.ts packages/web/src/widgets/point-cloud-viewer/lib/select-lod-nodes.ts packages/web/src/widgets/point-cloud-viewer/lib/select-lod-nodes.test.ts
git commit -m "#116 select progressive lod front within render budget"
```

---

### Task 8: Render-префикс чанка, единый Z-range и размер точки

**Files:**

- Modify: `packages/web/src/widgets/point-cloud-viewer/lib/build-vertex-colors-from-z.ts`
- Modify: `packages/web/src/widgets/point-cloud-viewer/lib/build-vertex-colors-from-z.test.ts`
- Create: `packages/web/src/widgets/point-cloud-viewer/lib/create-lod-chunk.ts`
- Create: `packages/web/src/widgets/point-cloud-viewer/lib/create-lod-chunk.test.ts`

**Interfaces:**

- Consumes: общий `positions`, node, overview Z-range, base world size и общая texture.
- Produces: `ZRange`, `readPositionsZRange`, `createLodChunk(resources): THREE.Points`.

- [ ] **Step 1: Write failing shared-range and prefix tests**

```ts
it("использует общий Z-range и только render-префикс", () => {
  const positions = new Float32Array([
    0, 0, 0, 0, 0, 10, 0, 0, 20, 1, 1, 100, 1, 1, 110,
  ]);
  const node = makeNode({
    offset: 0,
    pointCount: 5,
    renderPointCount: 3,
    subtreePointCount: 8,
  });
  const texture = new THREE.Texture();
  const points = createLodChunk({
    positions,
    node,
    nodeIndex: 2,
    zRange: { min: 0, max: 20 },
    basePointSize: 0.5,
    texture,
  });
  const position = points.geometry.getAttribute("position");
  const color = points.geometry.getAttribute("color");
  expect(position.count).toBe(3);
  expect(position.array.buffer).toBe(positions.buffer);
  expect(color.getX(0)).toBe(0);
  expect(color.getX(1)).toBe(0.5);
  expect(color.getX(2)).toBe(1);
  expect((points.material as THREE.PointsMaterial).size).toBeCloseTo(
    0.5 * Math.cbrt(8 / 3),
  );
  texture.dispose();
});
```

Также проверить пустой/плоский Z-range и что старый вызов color helper без range сохраняет прежнюю нормализацию.

- [ ] **Step 2: Run tests to verify they fail**

Run: `corepack pnpm -F web exec vitest run src/widgets/point-cloud-viewer/lib/create-lod-chunk.test.ts src/widgets/point-cloud-viewer/lib/build-vertex-colors-from-z.test.ts`
Expected: FAIL: chunk factory и внешний range отсутствуют.

- [ ] **Step 3: Add optional shared Z-range**

```ts
export interface ZRange {
  min: number;
  max: number;
}

export function readPositionsZRange(positions: Float32Array): ZRange {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (let offset = 2; offset < positions.length; offset += 3) {
    const z = positions[offset];
    if (z === undefined) continue;
    min = Math.min(min, z);
    max = Math.max(max, z);
  }
  return Number.isFinite(min) && Number.isFinite(max)
    ? { min, max }
    : { min: 0, max: 0 };
}
```

Изменить color helper на `buildVertexColorsFromPositions(positions, sharedRange?: ZRange)`: range = sharedRange ?? вычисленный из positions; `span = max - min`, `uniform = span < 1e-9`. Старые тесты не менять.

- [ ] **Step 4: Implement chunk factory without JS sampling**

```ts
export interface CreateLodChunkOptions {
  positions: Float32Array;
  node: PointCloudLodNode;
  nodeIndex: number;
  zRange: ZRange;
  basePointSize: number;
  texture: THREE.Texture;
}

export function createLodChunk(options: CreateLodChunkOptions): THREE.Points {
  const { positions, node, nodeIndex, zRange, basePointSize, texture } =
    options;
  const renderPositions = positions.subarray(
    node.offset * 3,
    (node.offset + node.renderPointCount) * 3,
  );
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(renderPositions, 3),
  );
  const colors = buildVertexColorsFromPositions(renderPositions, zRange);
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const material = new THREE.PointsMaterial({
    size:
      basePointSize * Math.cbrt(node.subtreePointCount / node.renderPointCount),
    vertexColors: true,
    sizeAttenuation: true,
    map: texture,
    alphaTest: 0.5,
    depthWrite: false,
    transparent: true,
    opacity: 1,
  });
  const points = new THREE.Points(geometry, material);
  points.name = `lod-chunk-${String(nodeIndex)}`;
  points.userData["lodNodeIndex"] = nodeIndex;
  return points;
}
```

`nodeIndex` — стабильный индекс в `lodNodes`; `offset` используется только для диапазона общего buffer.

- [ ] **Step 5: Run tests and commit**

Run: `corepack pnpm -F web exec vitest run src/widgets/point-cloud-viewer/lib/create-lod-chunk.test.ts src/widgets/point-cloud-viewer/lib/build-vertex-colors-from-z.test.ts`
Expected: PASS; нет выделения дополнительного positions buffer.

```bash
git diff --check
git add packages/web/src/widgets/point-cloud-viewer/lib/build-vertex-colors-from-z.ts packages/web/src/widgets/point-cloud-viewer/lib/build-vertex-colors-from-z.test.ts packages/web/src/widgets/point-cloud-viewer/lib/create-lod-chunk.ts packages/web/src/widgets/point-cloud-viewer/lib/create-lod-chunk.test.ts
git commit -m "#116 render lod prefixes with shared color range"
```

---

### Task 9: Atomic active/pending cache и GPU LRU 4M

**Files:**

- Create: `packages/web/src/widgets/point-cloud-viewer/lib/lod-chunk-cache.ts`
- Create: `packages/web/src/widgets/point-cloud-viewer/lib/lod-chunk-cache.test.ts`

**Interfaces:**

- Consumes: `createLodChunk`, selection из Task 7, `POINT_CLOUD_LOD_CACHE_POINT_BUDGET`.
- Produces:

```ts
export interface LodChunkCacheOptions {
  scene: THREE.Scene;
  nodes: readonly PointCloudLodNode[];
  positions: Float32Array;
  zRange: ZRange;
  basePointSize: number;
  texture: THREE.Texture;
  cacheBudget?: number;
  createChunk?: (node: PointCloudLodNode, nodeIndex: number) => THREE.Points;
}

export interface LodChunkCacheMetrics {
  cachedPointCount: number;
  activePointCount: number;
  activeChunkCount: number;
  gpuChunkBytes: number;
}

export class PointCloudLodChunkCache {
  constructor(options: LodChunkCacheOptions);
  replaceActive(nodeIndices: readonly number[]): void;
  getMetrics(): LodChunkCacheMetrics;
  clear(): void;
}
```

- [ ] **Step 1: Write failing cache lifecycle tests**

Использовать реальные `THREE.BufferGeometry`, `PointsMaterial` и `THREE.Texture`, без WebGLRenderer. Factory injection возвращает points и позволяет выбросить ошибку на заданном node. Проверить:

1. Commit нового набора атомарен; общий узел одновременно active+pending и в бюджете посчитан один раз.
2. Active/pending не вытесняются; inactive вытесняются oldest-first до ≤ 4M по render count.
3. Ошибка factory удаляет только новые entries, снимает pending у существующих, сохраняет прежний active scene набор.
4. Eviction/dispose удаляет объект из scene и вызывает geometry/material dispose, но не texture dispose.
5. `clear()` освобождает все entries; повторный clear безопасен; `gpuChunkBytes` равен фактическим position+color byteLength всех cached chunks.

Ключевой rollback test:

```ts
expect(() => cache.replaceActive([0, 2, 3])).toThrow("injected chunk failure");
expect(scene.children.map((child) => child.name)).toEqual([
  "lod-chunk-0",
  "lod-chunk-1",
]);
expect(cache.getMetrics().activeChunkCount).toBe(2);
expect(cache.getMetrics().cachedPointCount).toBeLessThanOrEqual(4_000_000);
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `corepack pnpm -F web exec vitest run src/widgets/point-cloud-viewer/lib/lod-chunk-cache.test.ts`
Expected: FAIL: cache отсутствует.

- [ ] **Step 3: Implement independent flags and transactional replacement**

Entry:

```ts
interface LodChunkEntry {
  nodeIndex: number;
  renderPointCount: number;
  points: THREE.Points;
  active: boolean;
  pending: boolean;
  lastUsed: number;
}
```

`replaceActive` сначала отмечает `pending = true` всем существующим entries нового набора, не меняя active. Для новых узлов вызвать `ensureCapacity`, создать points через factory, но не добавлять в scene до commit. При ошибке dispose/delete только entries, созданных этим вызовом; всем ранее существовавшим снять pending и повторно выбросить ошибку.

Commit: прежним active вне нового набора снять active и удалить из scene, сохранив в cache inactive. Новому набору выставить active=true/pending=false, добавить в scene только те, которые не были active. Общие узлы остаются в scene без remove/add мерцания. `lastUsed = ++clock` при каждом pending обращении.

- [ ] **Step 4: Implement pinned-budget eviction and exact metrics**

`ensureCapacity(incoming)` удаляет inactive с минимальным `lastUsed`, пока `cachedPointCount + incoming > cacheBudget`. Если inactive закончились — бросить `Error('Недостаточный бюджет GPU-кеша LOD')`; rollback сохраняет прежний active. Не вытеснять entry с active или pending. `gpuChunkBytes` суммировать `position.array.byteLength + color.array.byteLength` по всем cache entries, не только active.

`clear` вызывает dispose geometry/material каждого entry, удаляет из scene, очищает Map и counters. Texture не принадлежит entry.

- [ ] **Step 5: Run tests and commit**

Run: `corepack pnpm -F web exec vitest run src/widgets/point-cloud-viewer/lib/lod-chunk-cache.test.ts`
Expected: PASS, включая специально написанный test одновременного `active && pending`.

```bash
git diff --check
git add packages/web/src/widgets/point-cloud-viewer/lib/lod-chunk-cache.ts packages/web/src/widgets/point-cloud-viewer/lib/lod-chunk-cache.test.ts
git commit -m "#116 add transactional gpu lod cache with lru"
```

---

### Task 10: Первый overview-кадр, throttle/trailing и integration viewer

**Files:**

- Create: `packages/web/src/widgets/point-cloud-viewer/lib/point-cloud-lod-controller.ts`
- Create: `packages/web/src/widgets/point-cloud-viewer/lib/point-cloud-lod-controller.test.ts`
- Modify: `packages/web/src/widgets/point-cloud-viewer/lib/build-lod-view.ts`
- Modify: `packages/web/src/widgets/point-cloud-viewer/lib/build-lod-view.test.ts`
- Modify: `packages/web/src/widgets/point-cloud-viewer/ui/point-cloud-viewer.tsx`

**Interfaces:**

- Consumes: selection, chunk cache, `PointCloudScene.lodNodes`, текущий overview `THREE.Points`.
- Produces:

```ts
export interface PointCloudLodControllerOptions {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  nodes: readonly PointCloudLodNode[];
  positions: Float32Array;
  overview: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  zRange: ZRange;
  basePointSize: number;
  texture: THREE.Texture;
  cacheBudget?: number;
}

export class PointCloudLodController {
  constructor(options: PointCloudLodControllerOptions);
  update(viewportHeight: number, now?: number): void;
  notifyOverviewRendered(): void;
  dispose(): void;
}

export type PointCloudLodMode = "full" | "progressive" | "legacy-overview";
```

- [ ] **Step 1: Write failing mode and controller timing tests**

`buildLodView`: без overview → full; overview + непустые lodNodes → progressive; overview без nodes → legacy-overview. Старые поля `renderPositions/pickPositions/pointSizeScale` сохраняются.

Controller tests с fake timers:

1. До `notifyOverviewRendered` update только помечает dirty, не вызывает cache; первый render остаётся overview.
2. Следующий update атомарно скрывает overview после успешного replaceActive.
3. Изменения чаще 100 мс coalesce; trailing применяет последнюю camera/viewport; отсутствие изменений не пересчитывает selection.
4. Resize меняет selection даже без движения camera; failed replace оставляет прежний active/overview.
5. dispose отменяет trailing, очищает cache и освобождает overview geometry/material/texture один раз.

- [ ] **Step 2: Run tests to verify they fail**

Run: `corepack pnpm -F web exec vitest run src/widgets/point-cloud-viewer/lib/build-lod-view.test.ts src/widgets/point-cloud-viewer/lib/point-cloud-lod-controller.test.ts`
Expected: FAIL: progressive mode/controller отсутствуют.

- [ ] **Step 3: Implement controller state machine**

Controller хранит `hasRenderedOverviewFrame`, `dirty`, `lastAppliedAt`, `trailingTimer`, последние `camera.matrixWorldInverse.elements`, projection matrix и viewport height. `update` сначала сравнивает camera/viewport, затем:

```ts
if (!this.hasRenderedOverviewFrame) {
  this.dirty = true;
  return;
}
if (!this.dirty) return;
const elapsed = now - this.lastAppliedAt;
if (elapsed >= 100) {
  this.applySelection(now);
} else {
  this.scheduleTrailing(100 - elapsed);
}
```

`notifyOverviewRendered` устанавливает flag и dirty, а также публикует метрики overview: его position count, один visible chunk и `gpuChunkBytes = 0` (overview отдельно от chunk cache). `applySelection` обновляет camera/frustum matrices, вызывает `selectLodNodes`, затем `cache.replaceActive`; overview скрывается только после успешного commit. При throw прежний visible набор не меняется. `lastAppliedAt` обновляется после попытки, trailing не создаёт второй параллельный набор. После commit publish: activePointCount/chunkCount из cache и gpuChunkBytes всех cached chunks.

- [ ] **Step 4: Integrate without changing pick behavior in PR 2**

В `buildLodView` вернуть `mode`. В viewer progressive создать controller после overview; camera fit выполняется до первого loop. Цикл строго:

```ts
controls.update();
lodController?.update(height);
renderer.render(threeScene, camera);
lodController?.notifyOverviewRendered();
if (lodController === null) {
  publishPointCloudViewerMetrics({
    renderedPointCount: geometry.getAttribute("position").count,
    visibleChunkCount: 1,
    gpuChunkBytes: positions.byteLength + colors.byteLength,
  });
}
```

Baseline-адаптер из Task 1 выполняется только без progressive controller и не перезаписывает его metrics. Resize обновляет renderer как раньше; следующий update увидит height. В PR 2 условие скрытого pick остаётся `lodView.isOverviewLod`, то есть progressive ещё имеет прежний full-pick. Cleanup вызывает `lodController.dispose()` до pick disposal; для progressive controller владеет overview geometry/material/texture, legacy/full cleanup остаётся прежним без double dispose.

- [ ] **Step 5: Run viewer tests and smoke progressive rendering**

Run: `corepack pnpm -F web exec vitest run src/widgets/point-cloud-viewer && corepack pnpm -F web typecheck`
Expected: PASS.

Ручной smoke на `scene-cluster-5m.ply`: первый кадр overview; zoom увеличивает visibleChunkCount/детализацию, отдаление уменьшает; rendered ≤ 2M и cache ≤ 4M; измерение работает через прежний full-pick.

- [ ] **Step 6: Verify PR 2 and open it without merging**

Run: `corepack pnpm -F wasm build && corepack pnpm agent:check && corepack pnpm test:e2e`
Expected: PASS.

```bash
git diff --check
git add packages/shared packages/web/src/widgets/point-cloud-viewer
git commit -m "#116 add progressive camera dependent lod renderer"
git push
```

PR 2: `Part of #116`; reviewer + qa-engineer, закрыть Critical/Important. Merge только по явной команде пользователя.

---

### Task 11: CPU nearest-search с семантикой THREE.Points.raycast

**Files:**

- Create: `packages/web/src/widgets/point-cloud-viewer/lib/nearest-point-on-ray.ts`
- Create: `packages/web/src/widgets/point-cloud-viewer/lib/nearest-point-on-ray.test.ts`

**Interfaces:**

- Consumes: полные `positions`, `lodNodes`, ray/threshold/near/far.
- Produces:

```ts
export interface NearestPointHit {
  point: THREE.Vector3;
  sourcePoint: THREE.Vector3;
  sourceIndex: number;
  distance: number;
  distanceToRay: number;
}

export function nearestPointOnRay(options: {
  nodes: readonly PointCloudLodNode[];
  positions: Float32Array;
  ray: THREE.Ray;
  threshold: number;
  near: number;
  far: number;
}): NearestPointHit | null;
```

- [ ] **Step 1: Write failing differential tests against full raycast**

Создать synthetic tree с собственными точками root и детей. Для каждого ray построить полный `THREE.Points` на том же positions, установить threshold и сравнить первый sorted intersection:

- точки внутренних узлов не пропускаются;
- строгий threshold: `distanceSqToPoint < threshold²`, равенство отклоняется;
- near/far включаются;
- source за ray origin clamp'ится в origin, projected `hit.point` совпадает с Three;
- побеждает минимальный projected distance, не Euclidean distance sourcePoint;
- равный distance тай-брейк по node index и offset;
- луч мимо дерева → null;
- `sourcePoint/sourceIndex` доказывают выбор точки вне render-префикса oversized terminal.

Helper сравнения:

```ts
expect(hit).not.toBeNull();
expect(
  hit?.point.distanceTo(
    reference[0]?.point ?? new THREE.Vector3(NaN, NaN, NaN),
  ),
).toBeLessThan(1e-6);
expect(hit?.sourceIndex).toBe(reference[0]?.index);
expect(hit?.sourcePoint.toArray()).toEqual(
  Array.from(
    positions.slice(
      (hit?.sourceIndex ?? 0) * 3,
      (hit?.sourceIndex ?? 0) * 3 + 3,
    ),
  ),
);
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `corepack pnpm -F web exec vitest run src/widgets/point-cloud-viewer/lib/nearest-point-on-ray.test.ts`
Expected: FAIL: nearest-search отсутствует.

- [ ] **Step 3: Implement bbox traversal and exact candidate semantics**

Для узла создать Box3 center ± halfSize, расширить на threshold. `ray.intersectBox` отсекает невидимые/позади; начальная bbox distance — расстояние ray.origin до intersection (origin внутри даёт 0). Обходить candidates по возрастанию bbox distance, tie — node index. Если bbox distance > лучшего candidate distance, early-out.

Для каждого source index полного диапазона `[offset, offset + pointCount)`:

```ts
const sourcePoint = new THREE.Vector3().fromArray(positions, sourceIndex * 3);
const distanceSq = ray.distanceSqToPoint(sourcePoint);
if (!(distanceSq < threshold * threshold)) continue;
const projected = ray.closestPointToPoint(sourcePoint, new THREE.Vector3());
const distance = ray.origin.distanceTo(projected);
if (distance < near || distance > far) continue;
if (
  best !== null &&
  (distance > best.distance ||
    (distance === best.distance && sourceIndex > best.sourceIndex))
)
  continue;
best = {
  point: projected,
  sourcePoint,
  sourceIndex,
  distance,
  distanceToRay: Math.sqrt(distanceSq),
};
```

`Ray.closestPointToPoint` сам clamp'ит t к нулю. Не сортировать по sourcePoint distance. Собственные диапазоны всех посещённых узлов, включая внутренние, обязательны.

- [ ] **Step 4: Run differential tests and commit**

Run: `corepack pnpm -F web exec vitest run src/widgets/point-cloud-viewer/lib/nearest-point-on-ray.test.ts`
Expected: PASS для всех reference rays; нет пропуска full-range точек.

```bash
git diff --check
git add packages/web/src/widgets/point-cloud-viewer/lib/nearest-point-on-ray.ts packages/web/src/widgets/point-cloud-viewer/lib/nearest-point-on-ray.test.ts
git commit -m "#116 search full point cloud through lod hierarchy"
```

---

### Task 12: Удалить hidden full-pick на новом пути, сохранив measurement UX

**Files:**

- Modify: `packages/web/src/widgets/point-cloud-viewer/ui/point-cloud-viewer.tsx`
- Modify: `packages/web/src/widgets/point-cloud-viewer/lib/build-lod-view.test.ts`
- Create: `packages/web/src/widgets/point-cloud-viewer/lib/resolve-measure-hit.ts`
- Create: `packages/web/src/widgets/point-cloud-viewer/lib/resolve-measure-hit.test.ts`

**Interfaces:**

- Consumes: `nearestPointOnRay`, legacy `pickPoints`, `buildLodView.mode`.
- Produces: `resolveMeasureHit(options): NearestPointHit | THREE.Intersection | null` и `projectedMeasurePoint(hit)`; progressive не создаёт hidden full `THREE.Points`.

- [ ] **Step 1: Write failing resolver tests**

Проверить: progressive возвращает projected `nearestPointOnRay.point` и не вызывает legacy raycast; legacy вызывает `intersectObject` и возвращает первый hit; full использует visible full points. Добавить integration assertion, что в progressive scene отсутствует объект с `visible = false` и полным position count, а в legacy он остаётся.

```ts
it("progressive не вызывает raycast скрытого объекта", () => {
  const raycaster = new THREE.Raycaster();
  raycaster.ray.set(new THREE.Vector3(), new THREE.Vector3(0, 0, -1));
  raycaster.near = 0.1;
  raycaster.params.Points.threshold = 0.1;
  const pickPoints = new THREE.Points();
  const raycastSpy = vi.spyOn(pickPoints, "raycast");
  const hit = resolveMeasureHit({
    mode: "progressive",
    raycaster,
    pickPoints,
    nodes: [rootWithSinglePoint],
    positions: new Float32Array([0, 0, -5]),
  });
  expect(hit?.point.z).toBeCloseTo(-5);
  expect(raycastSpy).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `corepack pnpm -F web exec vitest run src/widgets/point-cloud-viewer/lib/resolve-measure-hit.test.ts src/widgets/point-cloud-viewer/lib/build-lod-view.test.ts`
Expected: FAIL: resolver отсутствует.

- [ ] **Step 3: Add small resolver and change only measure path**

```ts
export interface ResolveMeasureHitOptions {
  mode: PointCloudLodMode;
  raycaster: THREE.Raycaster;
  pickPoints: THREE.Points;
  nodes: readonly PointCloudLodNode[];
  positions: Float32Array;
}

export function resolveMeasureHit(
  options: ResolveMeasureHitOptions,
): NearestPointHit | THREE.Intersection | null {
  const { mode, raycaster, pickPoints, nodes, positions } = options;
  if (mode === "progressive") {
    return nearestPointOnRay({
      nodes,
      positions,
      ray: raycaster.ray,
      threshold: raycaster.params.Points.threshold,
      near: raycaster.near,
      far: raycaster.far,
    });
  }
  return raycaster.intersectObject(pickPoints, false)[0] ?? null;
}

export function projectedMeasurePoint(
  hit: NearestPointHit | THREE.Intersection | null,
): [number, number, number] | null {
  if (hit === null) return null;
  return [hit.point.x, hit.point.y, hit.point.z];
}
```

Viewer передаёт `sceneData.lodNodes ?? []`; `setMeasurePoint(projectedMeasurePoint(hit))` вызывается только при не-null результате. `setMeasurePoint` получает projected point, как раньше. Cuboid raycast и TransformControls не редактировать.

- [ ] **Step 4: Remove hidden object only for progressive**

Создание hidden pick выполнять только при `mode === 'legacy-overview'`; для `full` pickPoints = visible points; для `progressive` переменная pickPoints не используется в measure. Cleanup не должен ссылаться на несозданный hidden object. Threshold остаётся `Math.max(boundingRadius / 100, 1e-3)`.

- [ ] **Step 5: Run viewer suite and manual measurement smoke**

Run: `corepack pnpm -F web exec vitest run src/widgets/point-cloud-viewer && corepack pnpm -F web typecheck`
Expected: PASS. Ручной smoke на cluster: два измерения при разных zoom совпадают с reference полным raycast; tap/drag и кубоиды без регресса, скрытый full object отсутствует.

- [ ] **Step 6: Commit integration**

```bash
git diff --check
git add packages/web/src/widgets/point-cloud-viewer
git commit -m "#116 replace hidden full pick with cpu nearest search"
```

---

### Task 13: After-замеры, документация и PR 3

**Files:**

- Modify: `docs/perf-benchmark.md`
- Modify: `packages/wasm/AGENTS.md`
- Modify: `packages/web/AGENTS.md`
- Modify: `AGENTS.md`
- Read: `tmp/perf-results/before-lod/<baseline-commit>/`
- Read: `tmp/perf-results/after-lod/<final-commit>/`

**Interfaces:**

- Consumes: baseline Task 3 и финальный функциональный commit после Tasks 11–12.
- Produces: сопоставимый before/after отчёт и актуальная документация; M7 завершена только в PR 3.

- [ ] **Step 1: Run final checks before measuring**

Run: `corepack pnpm -F wasm build && corepack pnpm agent:check && corepack pnpm test:e2e`
Expected: PASS. `git diff --exit-code && git diff --cached --exit-code` подтверждает, что замеряется зафиксированный код.

- [ ] **Step 2: Run after series with identical scenes and instrumentation**

```bash
AFTER_COMMIT=$(git rev-parse --short HEAD)
PERF=1 PERF_RUNS=3 PERF_LABEL=after-lod PERF_COMMIT="$AFTER_COMMIT" E2E_PORT=5174 E2E_API_PORT=8095 corepack pnpm -F web exec playwright test e2e/perf.spec.ts
```

Expected: те же четыре обязательные сцены, 3 runs каждая, та же машина/Chromium/1280×800 и отсутствие параллельной нагрузки. Не копировать runs из before и не смешивать commits.

- [ ] **Step 3: Verify acceptance metrics before writing conclusions**

Для каждой after-сцены проверить: rendered ≤ 2M, gpuChunkBytes ≤ `4M × 24 = 96_000_000` байт для positions/colors чанков, zoom увеличивает детализацию центра/dense cluster, orbit FPS не деградирует относительно собственного before. Зафиксировать WASM high-water и worker heap; объяснить zoom FPS и import изменения фактическими числами. Если порог нарушен — вернуться к соответствующей задаче и исправить причину, не менять отчёт вместо кода.

- [ ] **Step 4: Update benchmark and agent documentation**

В `docs/perf-benchmark.md` добавить новый раздел #116: baseline/final commits, машина, браузер, таблицы import/heap/WASM/heap-worker/first frame/idle/orbit/zoom/render/chunks/GPU. Указать, что GPU bytes — расчётный размер атрибутов, не весь VRAM. Сравнить только собственный before/after.

Обновить:

- `packages/wasm/AGENTS.md`: `lodNodes`, consuming hierarchy, render-префиксы, memory order и diagnostics.
- `packages/web/AGENTS.md`: controller/selection/LRU/nearest-search, full и legacy fallback, perf debug.
- корневой `AGENTS.md`: ADR-029 и M7/#116 выполнены; M11 не затрагивать.

- [ ] **Step 5: Run documentation and final verification**

Run: `git diff --check && corepack pnpm agent:check && corepack pnpm test:e2e`
Expected: PASS. Проверить, что `tmp/perf-results` не staged, реальные числа совпадают JSON, нет заявления о третьей копии без доказательства и нет незаполненных ячеек отчёта.

- [ ] **Step 6: Commit and open PR 3 without merging**

```bash
git add docs/perf-benchmark.md packages/wasm/AGENTS.md packages/web/AGENTS.md AGENTS.md
git commit -m "#116 document progressive lod performance and architecture"
git push
```

PR 3: `Closes #116`, ссылка на спеку/план, таблица before/after, команды проверки и явное отсутствие больших сцен в CI. Прогнать reviewer, qa-engineer и contract-checker; закрыть Critical/Important. Merge и закрытие M7 — только после явной команды пользователя и зелёного CI.

---

## Completion Checklist

- [ ] Все обязательные сцены имеют собственные изолированные before/after по 3 runs.
- [ ] Cargo invariant tests доказывают lossless coordinate multiset и memory-safe порядок границы.
- [ ] Selection, first frame, trailing/resize, oversized и single-octant покрыты unit tests.
- [ ] Cache tests доказывают active+pending общих узлов, rollback, LRU и dispose.
- [ ] Nearest differential tests совпадают с полным Three.js raycast, включая projected point.
- [ ] Малые сцены и legacy mocks работают без изменений; e2e критический путь зелёный.
- [ ] Три PR созданы последовательно и ни один не merged без отдельной команды пользователя.
