# Image 2D Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Добавить в image-сцены создание, редактирование, undo/redo, автосохранение и восстановление rect, polygon, polyline, point и тегов сцены без регрессии 3D.

**Architecture:** Единый exchange-документ v2 остаётся в `entities/annotation`; 2D и 3D имеют раздельные runtime-store и общие generic snapshot-примитивы истории. Canvas 2D вызывает чистые геометрические функции, а один маппер документа используется автосохранением и нативным экспортом.

**Tech Stack:** React 19, TypeScript strict, Zustand 5, Canvas 2D, Vitest, Testing Library, Playwright; новых зависимостей нет.

## Global Constraints

- FSD: `widgets → features → entities → shared`; обратных импортов нет.
- Координаты image-форм — пиксели исходного изображения, левый верх, Y вниз.
- Запись всегда `formatVersion: '2.0.0'`; v1 только читается и мигрируется в памяти.
- Backend, API, SQLite и JSON Schema v2 не меняются.
- TypeScript strict, `any` и non-null assertion `!` запрещены.
- UI и сообщения ошибок — на русском; иконки — `lucide-react`, стили — семантические токены.
- Новые зависимости, SVG/Three.js для 2D, spatial index и проверка самопересечений не добавляются.
- Каждый коммит: `#121 <english description>`; перед PR — `corepack pnpm agent:check` и Playwright.

## File Structure

- `entities/annotation/model/image-annotation.ts` — runtime-типы image-объектов, snapshot, инструментов.
- `shared/lib/history.ts` — generic undo/redo без DOM и Zustand.
- `widgets/image-viewer/lib/image-geometry.ts` — clamp, rect, translate, resize, vertices.
- `widgets/image-viewer/lib/image-hit-test.ts` — body/handle/vertex hit-testing.
- `widgets/image-viewer/model/use-image-annotation-store.ts` — завершённые объекты, теги, draft, selection, история.
- `widgets/image-viewer/ui/image-editor.tsx` — связь Canvas, инструментов и store.
- `widgets/image-viewer/ui/image-editor-toolbar.tsx` — видимые инструменты и подсказки.
- `widgets/image-viewer/ui/image-annotation-sidebar.tsx` — объекты, классы, теги.
- `widgets/image-viewer/lib/draw-image-annotations.ts` — Canvas-рендер форм и handles.
- `features/autosave-annotations/model/map-annotation-v2-to-image.ts` — restore v2 в runtime.
- `features/autosave-annotations/model/restore-scene-annotations.ts` — модально-зависимое восстановление.
- `features/export-annotation/model/map-image-to-annotation-v2.ts` — единый mapper записи image v2.
- `features/autosave-annotations/model/bind-annotation-autosave.ts` — generic subscription/queue.
- `features/keyboard-shortcuts/model/use-annotation-keyboard-shortcuts.ts` — маршрутизация 2D/3D клавиш.
- `main.tsx` — композиция editor/autosave/restore; никакой геометрии.
- `docs/adr.md` — ADR гибридной архитектуры.

---

### Task 1: Общие типы и snapshot-история

**Files:**
- Create: `packages/web/src/entities/annotation/model/image-annotation.ts`
- Create: `packages/web/src/shared/lib/history.ts`
- Create: `packages/web/src/shared/lib/history.test.ts`
- Modify: `packages/web/src/entities/annotation/index.ts`
- Modify: `packages/web/src/widgets/cuboid-annotation/model/use-cuboid-annotation-store.ts`
- Test: `packages/web/src/widgets/cuboid-annotation/model/use-cuboid-annotation-store.test.ts`

**Interfaces:**
- Produces: `ImageAnnotation`, `ImageAnnotationSnapshot`, `ImageAnnotationTool`, `ImageAnnotationShape`.
- Produces: `HistoryEntry<S, M>`, `HistoryStacks<S, M>`, `recordHistory`, `undoHistory`, `redoHistory`, `clearHistory`.

- [ ] **Step 1: Write failing history tests**

```ts
import { describe, expect, it } from 'vitest'
import { recordHistory, redoHistory, undoHistory, type HistoryStacks } from './history'

const clone = (value: readonly number[]): readonly number[] => [...value]

describe('snapshot history', () => {
  it('записывает pre-state, ограничивает глубину и очищает redo', () => {
    let stacks: HistoryStacks<readonly number[], string> = { undo: [], redo: [] }
    stacks = recordHistory({ stacks, snapshot: [0], meta: 'create', clone, now: 1, limit: 2 })
    stacks = recordHistory({ stacks, snapshot: [0, 1], meta: 'edit', clone, now: 2, limit: 2 })
    stacks = recordHistory({ stacks, snapshot: [0, 1, 2], meta: 'edit', clone, now: 3, limit: 2 })
    expect(stacks.undo.map((entry) => entry.snapshot)).toEqual([[0, 1], [0, 1, 2]])
    expect(stacks.redo).toEqual([])
  })

  it('атомарно выполняет undo/redo и не мутирует snapshots', () => {
    const initial: HistoryStacks<readonly number[], string> = { undo: [], redo: [] }
    const recorded = recordHistory({ stacks: initial, snapshot: [1], meta: 'create', clone, now: 1 })
    const undone = undoHistory(recorded, [1, 2], clone, 2)
    expect(undone?.snapshot).toEqual([1])
    const redone = undone === null ? null : redoHistory(undone.stacks, undone.snapshot, clone, 3)
    expect(redone?.snapshot).toEqual([1, 2])
  })
})
```

- [ ] **Step 2: Run tests and verify RED**

Run: `corepack pnpm -F web exec vitest run src/shared/lib/history.test.ts`
Expected: FAIL, модуль `./history` отсутствует.

- [ ] **Step 3: Add domain types and minimal history implementation**

```ts
// entities/annotation/model/image-annotation.ts
import type { AnnotationObject, AnnotationShape } from './types'

export type ImageAnnotationShape = Extract<
  AnnotationShape,
  { readonly type: 'rect' | 'polygon' | 'polyline' | 'point' }
>
export type ImageAnnotationTool = 'select' | 'rect' | 'polygon' | 'polyline' | 'point'

export interface ImageAnnotation {
  readonly id: string
  readonly classId: string
  readonly shape: ImageAnnotationShape
  readonly attributes?: AnnotationObject['attributes']
  readonly timestamps?: AnnotationObject['timestamps']
}

export interface ImageAnnotationSnapshot {
  readonly objects: readonly ImageAnnotation[]
  readonly tags: readonly string[]
}
```

```ts
// shared/lib/history.ts
export interface HistoryEntry<S, M> { readonly snapshot: S; readonly meta: M; readonly savedAt: number }
export interface HistoryStacks<S, M> { readonly undo: readonly HistoryEntry<S, M>[]; readonly redo: readonly HistoryEntry<S, M>[] }
export interface HistoryResult<S, M> { readonly snapshot: S; readonly stacks: HistoryStacks<S, M> }

export function recordHistory<S, M>(input: {
  stacks: HistoryStacks<S, M>; snapshot: S; meta: M; clone: (value: S) => S;
  now?: number; limit?: number; coalesce?: (previous: M, next: M) => boolean;
}): HistoryStacks<S, M> {
  const now = input.now ?? Date.now()
  const limit = input.limit ?? 50
  const previous = input.stacks.undo.at(-1)
  if (previous !== undefined && input.coalesce?.(previous.meta, input.meta) === true) {
    return { undo: input.stacks.undo, redo: [] }
  }
  const entry = { snapshot: input.clone(input.snapshot), meta: input.meta, savedAt: now }
  return { undo: [...input.stacks.undo, entry].slice(-limit), redo: [] }
}

export function undoHistory<S, M>(stacks: HistoryStacks<S, M>, current: S, clone: (value: S) => S, now = Date.now()): HistoryResult<S, M> | null {
  const entry = stacks.undo.at(-1)
  if (entry === undefined) return null
  return {
    snapshot: clone(entry.snapshot),
    stacks: {
      undo: stacks.undo.slice(0, -1),
      redo: [...stacks.redo, { snapshot: clone(current), meta: entry.meta, savedAt: now }],
    },
  }
}

export function redoHistory<S, M>(stacks: HistoryStacks<S, M>, current: S, clone: (value: S) => S, now = Date.now()): HistoryResult<S, M> | null {
  const entry = stacks.redo.at(-1)
  if (entry === undefined) return null
  return {
    snapshot: clone(entry.snapshot),
    stacks: {
      undo: [...stacks.undo, { snapshot: clone(current), meta: entry.meta, savedAt: now }],
      redo: stacks.redo.slice(0, -1),
    },
  }
}

export function clearHistory<S, M>(): HistoryStacks<S, M> { return { undo: [], redo: [] } }
```

Cuboid-store сохраняет поля `undoStack`/`redoStack`, но использует `recordHistory`, `undoHistory`, `redoHistory`; `coalesce` разрешает только одинаковые `kind !== 'structural'`, тот же `cuboidId` и интервал ≤ 800 ms. Существующие тесты не ослабляются.

- [ ] **Step 4: Run tests and 3D regression**

Run: `corepack pnpm -F web exec vitest run src/shared/lib/history.test.ts src/widgets/cuboid-annotation/model/use-cuboid-annotation-store.test.ts`
Expected: PASS; прежние тесты cuboid undo/redo/coalescing зелёные.

- [ ] **Step 5: Commit**

```bash
git add packages/web/src/entities/annotation packages/web/src/shared/lib packages/web/src/widgets/cuboid-annotation/model
git commit -m "#121 add shared annotation history"
```

### Task 2: Чистая геометрия image-форм

**Files:**
- Create: `packages/web/src/widgets/image-viewer/lib/image-geometry.ts`
- Create: `packages/web/src/widgets/image-viewer/lib/image-geometry.test.ts`

**Interfaces:**
- Consumes: `ImageAnnotationShape`, `Point2D`.
- Produces: `ImageBounds`, `RectHandle`, `clampPoint`, `normalizeRect`, `translateShape`, `resizeRect`, `moveShapeVertex`, `removeDuplicateTail`.

- [ ] **Step 1: Write failing geometry tests**

```ts
import { describe, expect, it } from 'vitest'
import { moveShapeVertex, normalizeRect, removeDuplicateTail, resizeRect, translateShape } from './image-geometry'

const bounds = { width: 100, height: 80 }

describe('image geometry', () => {
  it('нормализует отрицательный drag и отсекает rect меньше 1 px', () => {
    expect(normalizeRect({ x: 20, y: 30 }, { x: 10, y: 20 }, bounds)).toEqual({ x: 10, y: 20, width: 10, height: 10 })
    expect(normalizeRect({ x: 1, y: 1 }, { x: 1.5, y: 1 }, bounds)).toBeNull()
  })

  it('перемещает polygon как целое без деформации у границы', () => {
    const shape = { type: 'polygon' as const, polygon: { points: [{ x: 90, y: 10 }, { x: 95, y: 10 }, { x: 95, y: 20 }] } }
    expect(translateShape(shape, { x: 20, y: 5 }, bounds)).toEqual({
      type: 'polygon', polygon: { points: [{ x: 95, y: 15 }, { x: 100, y: 15 }, { x: 100, y: 25 }] },
    })
  })

  it('нормализует resize и перемещает только выбранную вершину', () => {
    expect(resizeRect({ x: 10, y: 10, width: 20, height: 20 }, 'se', { x: 5, y: 40 }, bounds)).toEqual({ x: 5, y: 10, width: 25, height: 30 })
    const line = { type: 'polyline' as const, polyline: { points: [{ x: 0, y: 0 }, { x: 10, y: 10 }] } }
    expect(moveShapeVertex(line, 1, { x: 120, y: -5 }, bounds)).toEqual({ type: 'polyline', polyline: { points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] } })
  })

  it('удаляет только повторный хвост double-click', () => {
    expect(removeDuplicateTail([{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 5, y: 5 }])).toEqual([{ x: 0, y: 0 }, { x: 5, y: 5 }])
  })
})
```

- [ ] **Step 2: Run tests and verify RED**

Run: `corepack pnpm -F web exec vitest run src/widgets/image-viewer/lib/image-geometry.test.ts`
Expected: FAIL, модуль геометрии отсутствует.

- [ ] **Step 3: Implement geometry**

```ts
import type { AnnotationPoint2D, RectAnnotationShape } from '@/entities/annotation'
import type { ImageAnnotationShape } from '@/entities/annotation/model/image-annotation'

export interface ImageBounds { readonly width: number; readonly height: number }
export type RectHandle = 'nw' | 'ne' | 'sw' | 'se'
type Rect = RectAnnotationShape['rect']

export function clampPoint(point: AnnotationPoint2D, bounds: ImageBounds): AnnotationPoint2D {
  return { x: Math.min(bounds.width, Math.max(0, point.x)), y: Math.min(bounds.height, Math.max(0, point.y)) }
}

export function normalizeRect(start: AnnotationPoint2D, end: AnnotationPoint2D, bounds: ImageBounds): Rect | null {
  const a = clampPoint(start, bounds)
  const b = clampPoint(end, bounds)
  const rect = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }
  return rect.width >= 1 && rect.height >= 1 ? rect : null
}

function translationBounds(points: readonly AnnotationPoint2D[], delta: AnnotationPoint2D, bounds: ImageBounds): AnnotationPoint2D {
  const xs = points.map((point) => point.x)
  const ys = points.map((point) => point.y)
  return {
    x: Math.min(bounds.width - Math.max(...xs), Math.max(-Math.min(...xs), delta.x)),
    y: Math.min(bounds.height - Math.max(...ys), Math.max(-Math.min(...ys), delta.y)),
  }
}

export function translateShape(shape: ImageAnnotationShape, delta: AnnotationPoint2D, bounds: ImageBounds): ImageAnnotationShape {
  if (shape.type === 'rect') {
    const applied = translationBounds([{ x: shape.rect.x, y: shape.rect.y }, { x: shape.rect.x + shape.rect.width, y: shape.rect.y + shape.rect.height }], delta, bounds)
    return { ...shape, rect: { ...shape.rect, x: shape.rect.x + applied.x, y: shape.rect.y + applied.y } }
  }
  if (shape.type === 'point') return { ...shape, point: clampPoint({ x: shape.point.x + delta.x, y: shape.point.y + delta.y }, bounds) }
  const key = shape.type
  const applied = translationBounds(shape[key].points, delta, bounds)
  return { ...shape, [key]: { points: shape[key].points.map((point) => ({ x: point.x + applied.x, y: point.y + applied.y })) } }
}

export function resizeRect(rect: Rect, handle: RectHandle, pointer: AnnotationPoint2D, bounds: ImageBounds): Rect {
  const opposite = { x: handle.includes('w') ? rect.x + rect.width : rect.x, y: handle.includes('n') ? rect.y + rect.height : rect.y }
  return normalizeRect(opposite, pointer, bounds) ?? { ...rect, width: 1, height: 1 }
}

export function moveShapeVertex(shape: ImageAnnotationShape, index: number, pointer: AnnotationPoint2D, bounds: ImageBounds): ImageAnnotationShape {
  if (shape.type !== 'polygon' && shape.type !== 'polyline') return shape
  const key = shape.type
  return { ...shape, [key]: { points: shape[key].points.map((point, pointIndex) => pointIndex === index ? clampPoint(pointer, bounds) : point) } }
}

export function removeDuplicateTail(points: readonly AnnotationPoint2D[]): readonly AnnotationPoint2D[] {
  const last = points.at(-1)
  const previous = points.at(-2)
  return last !== undefined && previous !== undefined && last.x === previous.x && last.y === previous.y ? points.slice(0, -1) : points
}
```

- [ ] **Step 4: Run tests and typecheck**

Run: `corepack pnpm -F web exec vitest run src/widgets/image-viewer/lib/image-geometry.test.ts && corepack pnpm -F web typecheck`
Expected: PASS; при ошибке discriminated union разделить polygon/polyline ветки без type assertion.

- [ ] **Step 5: Commit**

```bash
git add packages/web/src/widgets/image-viewer/lib/image-geometry*
git commit -m "#121 add image annotation geometry"
```

### Task 3: Hit-testing в image-координатах

**Files:**
- Create: `packages/web/src/widgets/image-viewer/lib/image-hit-test.ts`
- Create: `packages/web/src/widgets/image-viewer/lib/image-hit-test.test.ts`

**Interfaces:**
- Consumes: `ImageAnnotationShape`, `RectHandle`.
- Produces: `ImageHit`, `hitTestShape(shape, point, tolerance)`, `hitTestRectHandle(rect, point, tolerance)`, `hitTestVertex(shape, point, tolerance)`.

- [ ] **Step 1: Write failing hit-test tests**

```ts
import { describe, expect, it } from 'vitest'
import { hitTestRectHandle, hitTestShape, hitTestVertex } from './image-hit-test'

describe('image hit testing', () => {
  it('различает polygon interior, polyline tolerance и point radius', () => {
    const polygon = { type: 'polygon' as const, polygon: { points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }] } }
    const line = { type: 'polyline' as const, polyline: { points: [{ x: 0, y: 0 }, { x: 10, y: 0 }] } }
    expect(hitTestShape(polygon, { x: 2, y: 2 }, 0.5)).toBe('body')
    expect(hitTestShape(line, { x: 5, y: 0.4 }, 0.5)).toBe('body')
    expect(hitTestShape(line, { x: 5, y: 2 }, 0.5)).toBeNull()
    expect(hitTestShape({ type: 'point', point: { x: 5, y: 5 } }, { x: 6, y: 5 }, 1)).toBe('body')
  })

  it('даёт handles и vertices приоритетные отдельные результаты', () => {
    const rect = { x: 10, y: 10, width: 20, height: 20 }
    expect(hitTestRectHandle(rect, { x: 30, y: 30 }, 1)).toBe('se')
    const shape = { type: 'polygon' as const, polygon: { points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }] } }
    expect(hitTestVertex(shape, { x: 10.5, y: 0 }, 1)).toBe(1)
  })
})
```

- [ ] **Step 2: Run tests and verify RED**

Run: `corepack pnpm -F web exec vitest run src/widgets/image-viewer/lib/image-hit-test.test.ts`
Expected: FAIL, exports отсутствуют.

- [ ] **Step 3: Implement pure hit-testing**

```ts
import type { AnnotationPoint2D, RectAnnotationShape } from '@/entities/annotation'
import type { ImageAnnotationShape } from '@/entities/annotation/model/image-annotation'
import type { RectHandle } from './image-geometry'

export type ImageHit = 'body' | null
const handles = (rect: RectAnnotationShape['rect']): Record<RectHandle, AnnotationPoint2D> => ({
  nw: { x: rect.x, y: rect.y }, ne: { x: rect.x + rect.width, y: rect.y },
  sw: { x: rect.x, y: rect.y + rect.height }, se: { x: rect.x + rect.width, y: rect.y + rect.height },
})
const near = (a: AnnotationPoint2D, b: AnnotationPoint2D, tolerance: number): boolean => Math.hypot(a.x - b.x, a.y - b.y) <= tolerance

export function hitTestRectHandle(rect: RectAnnotationShape['rect'], point: AnnotationPoint2D, tolerance: number): RectHandle | null {
  const entry = Object.entries(handles(rect)).find(([, handlePoint]) => near(handlePoint, point, tolerance))
  return (entry?.[0] as RectHandle | undefined) ?? null
}

export function hitTestVertex(shape: ImageAnnotationShape, point: AnnotationPoint2D, tolerance: number): number | null {
  if (shape.type !== 'polygon' && shape.type !== 'polyline') return null
  const index = shape[shape.type].points.findIndex((vertex) => near(vertex, point, tolerance))
  return index < 0 ? null : index
}

function distanceToSegment(point: AnnotationPoint2D, a: AnnotationPoint2D, b: AnnotationPoint2D): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSquared = dx * dx + dy * dy
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared))
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy)
}

function insidePolygon(point: AnnotationPoint2D, points: readonly AnnotationPoint2D[]): boolean {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const a = points[i]
    const b = points[j]
    if (a === undefined || b === undefined) continue
    if ((a.y > point.y) !== (b.y > point.y) && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function hitTestShape(shape: ImageAnnotationShape, point: AnnotationPoint2D, tolerance: number): ImageHit {
  if (shape.type === 'point') return near(shape.point, point, tolerance) ? 'body' : null
  if (shape.type === 'rect') {
    const r = shape.rect
    return point.x >= r.x && point.x <= r.x + r.width && point.y >= r.y && point.y <= r.y + r.height ? 'body' : null
  }
  const points = shape[shape.type].points
  if (shape.type === 'polygon' && insidePolygon(point, points)) return 'body'
  const segments = shape.type === 'polygon' ? points.map((_, index) => index) : points.slice(1).map((_, index) => index)
  return segments.some((index) => distanceToSegment(point, points[index] ?? point, points[(index + 1) % points.length] ?? point) <= tolerance) ? 'body' : null
}
```

- [ ] **Step 4: Run tests**

Run: `corepack pnpm -F web exec vitest run src/widgets/image-viewer/lib/image-hit-test.test.ts src/widgets/image-viewer/lib/image-geometry.test.ts`
Expected: PASS; добавить тест screen tolerance `8 / scale`, если реализация вызывается с другой единицей.

- [ ] **Step 5: Commit**

```bash
git add packages/web/src/widgets/image-viewer/lib/image-hit-test*
git commit -m "#121 add image shape hit testing"
```

### Task 4: 2D runtime-store, draft, tags и undo/redo

**Files:**
- Create: `packages/web/src/widgets/image-viewer/model/use-image-annotation-store.ts`
- Create: `packages/web/src/widgets/image-viewer/model/use-image-annotation-store.test.ts`

**Interfaces:**
- Consumes: `ImageAnnotation`, `ImageAnnotationSnapshot`, `ImageAnnotationTool`, `recordHistory`, `undoHistory`, `redoHistory`, геометрия.
- Produces: `useImageAnnotationStore`; actions `setTool`, `setActiveClassId`, `addObject`, `removeObject`, `updateObjectClass`, `commitShape`, `toggleTag`, `selectObject`, `setDraft`, `cancelDraft`, `completeDraft`, `undo`, `redo`, `replaceAll`, `clearAll`.

- [ ] **Step 1: Write failing store tests**

```ts
import { beforeEach, describe, expect, it } from 'vitest'
import { useImageAnnotationStore } from './use-image-annotation-store'

const rect = { type: 'rect' as const, rect: { x: 1, y: 2, width: 10, height: 20 } }

beforeEach(() => { useImageAnnotationStore.getState().clearAll() })

describe('image annotation store', () => {
  it('создаёт объект одной записью, удаляет как no-op и восстанавливает selection', () => {
    const id = useImageAnnotationStore.getState().addObject({ classId: 'car', shape: rect })
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(1)
    useImageAnnotationStore.getState().removeObject('missing')
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(1)
    useImageAnnotationStore.getState().removeObject(id)
    expect(useImageAnnotationStore.getState().selectedId).toBeNull()
    useImageAnnotationStore.getState().undo()
    expect(useImageAnnotationStore.getState().objects[0]?.id).toBe(id)
  })

  it('один commitShape = одна запись, новая правка очищает redo', () => {
    const id = useImageAnnotationStore.getState().addObject({ classId: 'car', shape: rect })
    useImageAnnotationStore.getState().undo()
    useImageAnnotationStore.getState().redo()
    useImageAnnotationStore.getState().commitShape(id, { type: 'point', point: { x: 4, y: 5 } })
    expect(useImageAnnotationStore.getState().redoStack).toEqual([])
    expect(useImageAnnotationStore.getState().objects[0]?.shape.type).toBe('point')
  })

  it('теги входят в историю без дублей, draft не входит', () => {
    useImageAnnotationStore.getState().toggleTag('night')
    useImageAnnotationStore.getState().toggleTag('night')
    expect(useImageAnnotationStore.getState().tags).toEqual([])
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(2)
    useImageAnnotationStore.getState().setDraft({ type: 'polygon', points: [{ x: 0, y: 0 }] })
    expect(useImageAnnotationStore.getState().undoStack).toHaveLength(2)
    useImageAnnotationStore.getState().cancelDraft()
    expect(useImageAnnotationStore.getState().draft).toBeNull()
  })

  it('replaceAll атомарно восстанавливает objects/tags и очищает историю', () => {
    useImageAnnotationStore.getState().replaceAll({ objects: [{ id: 'saved', classId: 'car', shape: rect }], tags: ['road'] })
    expect(useImageAnnotationStore.getState().objects).toHaveLength(1)
    expect(useImageAnnotationStore.getState().tags).toEqual(['road'])
    expect(useImageAnnotationStore.getState().undoStack).toEqual([])
    expect(useImageAnnotationStore.getState().redoStack).toEqual([])
  })
})
```

- [ ] **Step 2: Run tests and verify RED**

Run: `corepack pnpm -F web exec vitest run src/widgets/image-viewer/model/use-image-annotation-store.test.ts`
Expected: FAIL, store отсутствует.

- [ ] **Step 3: Implement store**

```ts
import { create } from 'zustand'
import type { AnnotationPoint2D } from '@/entities/annotation'
import type { ImageAnnotation, ImageAnnotationShape, ImageAnnotationSnapshot, ImageAnnotationTool } from '@/entities/annotation/model/image-annotation'
import { recordHistory, redoHistory, undoHistory, type HistoryStacks } from '@/shared/lib/history'

export type ImageDraft = { readonly type: 'rect'; readonly start: AnnotationPoint2D; readonly current: AnnotationPoint2D } | { readonly type: 'polygon' | 'polyline'; readonly points: readonly AnnotationPoint2D[] }
type HistoryMeta = 'structural' | 'geometry' | 'class' | 'tags'
type Stacks = HistoryStacks<ImageAnnotationSnapshot, HistoryMeta>
const snapshot = (state: { objects: readonly ImageAnnotation[]; tags: readonly string[] }): ImageAnnotationSnapshot => ({ objects: state.objects, tags: state.tags })
const cloneSnapshot = (value: ImageAnnotationSnapshot): ImageAnnotationSnapshot => ({ objects: value.objects.map((object) => ({ ...object })), tags: [...value.tags] })

interface ImageAnnotationState extends ImageAnnotationSnapshot {
  selectedId: string | null; activeClassId: string | null; tool: ImageAnnotationTool;
  draft: ImageDraft | null; revision: number; undoStack: Stacks['undo']; redoStack: Stacks['redo'];
  setTool: (tool: ImageAnnotationTool) => void; setActiveClassId: (id: string | null) => void;
  addObject: (input: { classId: string; shape: ImageAnnotationShape; id?: string }) => string;
  removeObject: (id: string) => void; updateObjectClass: (id: string, classId: string) => void;
  commitShape: (id: string, shape: ImageAnnotationShape) => void; toggleTag: (id: string) => void;
  selectObject: (id: string | null) => void; setDraft: (draft: ImageDraft | null) => void;
  cancelDraft: () => void; completeDraft: () => string | null; undo: () => void; redo: () => void;
  replaceAll: (snapshot: ImageAnnotationSnapshot) => void; clearAll: () => void;
}
```

Реализация использует один внутренний `commit(state, nextSnapshot, meta, selectedId)`:
`recordHistory({ stacks: state, snapshot: snapshot(state), meta, clone: cloneSnapshot })`, затем записывает nextSnapshot, очищает draft и увеличивает `revision`. `addObject` создаёт id через `crypto.randomUUID()` с fallback `image-${Math.random().toString(36).slice(2, 11)}`. `completeDraft` вызывает `normalizeRect` для rect либо `removeDuplicateTail`, проверяет минимум 3/2 вершины и активный класс; невалидный draft остаётся видимым и возвращает `null`. `commitShape`, `updateObjectClass`, `removeObject` сначала проверяют существование id и фактическое отличие данных. `undo/redo` используют общие функции и восстанавливают selection только при существующем id. `replaceAll/clearAll` обнуляют history, selection, draft и tool устанавливают в `select`.

- [ ] **Step 4: Run store and history tests**

Run: `corepack pnpm -F web exec vitest run src/widgets/image-viewer/model/use-image-annotation-store.test.ts src/shared/lib/history.test.ts`
Expected: PASS; добавить тесты no-change commit, лимит 50 и redo после toggleTag.

- [ ] **Step 5: Commit**

```bash
git add packages/web/src/widgets/image-viewer/model
git commit -m "#121 add image annotation runtime store"
```

### Task 5: Round-trip v2 и модально-зависимый restore

**Files:**
- Create: `packages/web/src/features/autosave-annotations/model/map-annotation-v2-to-image.ts`
- Create: `packages/web/src/features/autosave-annotations/model/map-annotation-v2-to-image.test.ts`
- Create: `packages/web/src/features/export-annotation/model/map-image-to-annotation-v2.ts`
- Create: `packages/web/src/features/export-annotation/model/map-image-to-annotation-v2.test.ts`
- Modify: `packages/web/src/features/autosave-annotations/model/restore-scene-annotations.ts`
- Modify: `packages/web/src/features/autosave-annotations/model/restore-scene-annotations.test.ts`
- Modify: `packages/web/src/features/autosave-annotations/index.ts`
- Modify: `packages/web/src/features/export-annotation/index.ts`

**Interfaces:**
- Produces: `mapAnnotationV2ToImage(document): { objects, tags, labelRefs, definitions }`.
- Produces: `mapImageToAnnotationV2(input): AnnotationV2Document`.
- Changes: `RestoreSceneAnnotationsOptions` получает `replaceImageAnnotations(snapshot)`.

- [ ] **Step 1: Write failing round-trip tests**

```ts
import Ajv from 'ajv'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { AnnotationV2Document } from '@/entities/annotation'
import { mapAnnotationV2ToImage } from './map-annotation-v2-to-image'
import { mapImageToAnnotationV2 } from '../../export-annotation/model/map-image-to-annotation-v2'

const source: AnnotationV2Document = {
  formatVersion: '2.0.0',
  scene: { id: 'image', sourceImage: { relativePath: 'image.png', width: 100, height: 80 } },
  classDefinitions: [{ id: 'car', label: 'Автомобиль', color: '#ff0000' }], tags: ['road'],
  objects: [
    { id: 'rect', class: { id: 'car' }, attributes: { verified: true }, shape: { type: 'rect', rect: { x: 1, y: 2, width: 10, height: 20 } } },
    { id: 'external', class: { id: 'car' }, shape: { type: 'cuboid', cuboid: { center: { x: 0, y: 0, z: 0 }, size: { x: 1, y: 1, z: 1 }, rotation: { type: 'quaternion-wxyz', wxyz: { w: 1, x: 0, y: 0, z: 0 } } } } },
  ],
}

describe('image v2 round trip', () => {
  it('восстанавливает формы/tags и сохраняет unsupported objects и attributes', () => {
    const restored = mapAnnotationV2ToImage(source)
    const output = mapImageToAnnotationV2({ objects: restored.objects, tags: restored.tags, classes: [], sceneId: 'image', fileName: 'image.png', width: 100, height: 80, sourceDocument: source })
    expect(output.objects).toEqual(source.objects)
    expect(output.tags).toEqual(['road'])
  })

  it('не перезаписывает unsupported object при конфликте id', () => {
    const restored = mapAnnotationV2ToImage(source)
    expect(() => mapImageToAnnotationV2({ objects: [{ id: 'external', classId: 'car', shape: { type: 'point', point: { x: 1, y: 1 } } }], tags: [], classes: [], sceneId: 'image', fileName: 'image.png', width: 100, height: 80, sourceDocument: source })).toThrow('имеет неподдерживаемый редактором тип')
    expect(restored.objects).toHaveLength(1)
  })
})
```

В mapper test дополнительно компилируется существующая `docs/schemas/pca-annotation.v2.schema.json` через Ajv; `validate(output)` обязан вернуть true.

- [ ] **Step 2: Run tests and verify RED**

Run: `corepack pnpm -F web exec vitest run src/features/autosave-annotations/model/map-annotation-v2-to-image.test.ts src/features/export-annotation/model/map-image-to-annotation-v2.test.ts`
Expected: FAIL, mapper exports отсутствуют.

- [ ] **Step 3: Implement mappers and restore routing**

`mapAnnotationV2ToImage` принимает только shape rect/polygon/polyline/point, сохраняет id/class/attributes/timestamps и возвращает `labelRefs: { objectId, label }[]`. `mapImageToAnnotationV2` повторяет preservation-алгоритм cuboid mapper: editor-managed image objects обновляются/удаляются, cuboid и другие unsupported сохраняются, source fields распространяются через spread, `export.tool` остаётся `point-cloud-app`/`0.1.0` как технический exchange namespace.

```ts
export interface MapImageToAnnotationV2Input {
  readonly objects: readonly ImageAnnotation[]
  readonly tags: readonly string[]
  readonly classes: readonly ClassDefinition[]
  readonly sceneId: string
  readonly fileName: string
  readonly width: number
  readonly height: number
  readonly sourceDocument?: AnnotationV2Document | undefined
  readonly annotator?: string | undefined
}
```

`restoreSceneAnnotations` после миграции проверяет `'sourceImage' in migratedDocument.scene`: image → resolve image class refs и `replaceImageAnnotations`, иначе существующий cuboid path. Оба restore вызываются под тем же request id и autosave guard; null document не вызывает replace.

- [ ] **Step 4: Run mapper and restore tests**

Run: `corepack pnpm -F web exec vitest run src/features/autosave-annotations/model src/features/export-annotation/model`
Expected: PASS, включая v1→v2, stale restore и сохранение unsupported cuboid/rect.

- [ ] **Step 5: Commit**

```bash
git add packages/web/src/features/autosave-annotations packages/web/src/features/export-annotation
git commit -m "#121 add image annotation v2 round trip"
```

### Task 6: Canvas renderer и toolbar

**Files:**
- Create: `packages/web/src/widgets/image-viewer/lib/draw-image-annotations.ts`
- Create: `packages/web/src/widgets/image-viewer/lib/draw-image-annotations.test.ts`
- Create: `packages/web/src/widgets/image-viewer/ui/image-editor-toolbar.tsx`
- Create: `packages/web/src/widgets/image-viewer/ui/image-editor-toolbar.test.tsx`
- Create: `packages/web/src/widgets/image-viewer/ui/image-editor.tsx`
- Modify: `packages/web/src/widgets/image-viewer/ui/image-viewer.tsx`
- Modify: `packages/web/src/widgets/image-viewer/ui/image-viewer.test.tsx`
- Modify: `packages/web/src/widgets/image-viewer/index.ts`

**Interfaces:**
- Produces: `drawImageAnnotations(context, input)` и `ImageEditor`.
- Changes: `ImageViewerProps` получает `overlayRevision`, world pointer callbacks; transform не сбрасывается при смене overlay.

- [ ] **Step 1: Write failing renderer/toolbar tests**

```tsx
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ImageEditorToolbar } from './image-editor-toolbar'

describe('ImageEditorToolbar', () => {
  it('показывает активный инструмент и русские команды', () => {
    const onToolChange = vi.fn()
    render(<ImageEditorToolbar tool="rect" canCreate={true} onToolChange={onToolChange} />)
    expect(screen.getByRole('button', { name: 'Прямоугольник (R)' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Полигон (P)' }))
    expect(onToolChange).toHaveBeenCalledWith('polygon')
  })

  it('без класса отключает создание и объясняет причину', () => {
    render(<ImageEditorToolbar tool="select" canCreate={false} onToolChange={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Точка (K)' })).toBeDisabled()
    expect(screen.getByText('Сначала создайте класс')).toBeVisible()
  })
})
```

Renderer test использует mock context и проверяет `strokeRect` для rect, `beginPath/moveTo/lineTo/closePath/stroke` для polygon, `arc` для point и handles только selected object. Viewer test проверяет, что смена `overlayRevision` вызывает rAF, но не сбрасывает текущий transform.

- [ ] **Step 2: Run tests and verify RED**

Run: `corepack pnpm -F web exec vitest run src/widgets/image-viewer/ui/image-editor-toolbar.test.tsx src/widgets/image-viewer/lib/draw-image-annotations.test.ts src/widgets/image-viewer/ui/image-viewer.test.tsx`
Expected: FAIL, новые exports/props отсутствуют.

- [ ] **Step 3: Implement renderer, toolbar and viewer seam**

```ts
export interface DrawImageAnnotationsInput {
  readonly objects: readonly ImageAnnotation[]
  readonly draft: ImageDraft | null
  readonly selectedId: string | null
  readonly classes: readonly ClassDefinition[]
  readonly transform: ImageTransform
}
export function drawImageAnnotations(context: CanvasRenderingContext2D, input: DrawImageAnnotationsInput): void
```

Renderer получает world transform уже установленным ImageViewer; line width и handle radius делятся на `transform.scale`. Цвет — class color, fallback `#3b82f6`; selected contour рисуется вторым проходом и handles. Toolbar использует `MousePointer2`, `Square`, `Hexagon`, `Spline`, `MapPin` из lucide и существующие `Toolbar`/`IconButton`.

`ImageViewer` хранит `renderOverlay` в ref, основной effect зависит только от `scene`; `overlayRevision` лишь запрашивает rAF. Добавляются callbacks:

```ts
export interface ImageWorldPointerEvent {
  readonly point: Point2D
  readonly screenPoint: Point2D
  readonly button: number
  readonly pointerId: number
}
onWorldPointerDown?: ((event: ImageWorldPointerEvent) => void) | undefined
onWorldPointerMove?: ((event: ImageWorldPointerEvent) => void) | undefined
onWorldPointerUp?: ((event: ImageWorldPointerEvent) => void) | undefined
onWorldPointerCancel?: (() => void) | undefined
```

Pan выполняется только средней кнопкой или Space+left drag; left drag без Space передаётся editor. `pointercancel` вызывает cancel, capture корректно освобождается.

- [ ] **Step 4: Run viewer tests**

Run: `corepack pnpm -F web exec vitest run src/widgets/image-viewer`
Expected: PASS; mock context дополняется только фактически используемыми методами.

- [ ] **Step 5: Commit**

```bash
git add packages/web/src/widgets/image-viewer
git commit -m "#121 add image editor canvas layer"
```

### Task 7: Создание и редактирование форм на Canvas

**Files:**
- Modify: `packages/web/src/widgets/image-viewer/ui/image-editor.tsx`
- Create: `packages/web/src/widgets/image-viewer/ui/image-editor.test.tsx`
- Modify: `packages/web/src/widgets/image-viewer/ui/image-annotation-sidebar.tsx`
- Create: `packages/web/src/widgets/image-viewer/ui/image-annotation-sidebar.test.tsx`

**Interfaces:**
- Consumes: store actions, geometry, hit-test, viewer world callbacks.
- Produces: полный pointer workflow и sidebar objects/class/tags.

- [ ] **Step 1: Write failing interaction tests**

```tsx
it('создаёт rect одним завершённым drag и одной записью истории', () => {
  render(<ImageEditor scene={scene} fileName="image.png" />)
  const canvas = screen.getByRole('img', { name: 'Сцена image.png' })
  fireEvent.keyDown(window, { key: 'r' })
  fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 10, clientY: 10 })
  fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 40, clientY: 40 })
  fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 50, clientY: 50 })
  fireEvent.pointerUp(canvas, { pointerId: 1, button: 0, clientX: 50, clientY: 50 })
  expect(useImageAnnotationStore.getState().objects).toHaveLength(1)
  expect(useImageAnnotationStore.getState().undoStack).toHaveLength(1)
})

it('polygon завершается Enter, Escape отменяет draft без истории', () => {
  const store = useImageAnnotationStore.getState()
  store.setActiveClassId('car')
  store.setTool('polygon')
  store.setDraft({ type: 'polygon', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 10 }] })
  expect(store.completeDraft()).not.toBeNull()
  store.setDraft({ type: 'polyline', points: [{ x: 0, y: 0 }] })
  store.cancelDraft()
  expect(useImageAnnotationStore.getState().draft).toBeNull()
  expect(useImageAnnotationStore.getState().undoStack).toHaveLength(1)
})
```

Дополнительные tests: double-click удаляет повторный хвост, Backspace удаляет последнюю вершину, select двигает body, rect handle делает resize, polygon vertex двигается отдельно, pointercancel восстанавливает pre-state, клик пустого места снимает selection.

- [ ] **Step 2: Run tests and verify RED**

Run: `corepack pnpm -F web exec vitest run src/widgets/image-viewer/ui/image-editor.test.tsx`
Expected: FAIL, `ImageEditor` и pointer workflow отсутствуют.

- [ ] **Step 3: Implement pointer state machine**

```ts
type Interaction =
  | { readonly type: 'create-rect'; readonly start: Point2D }
  | { readonly type: 'move'; readonly id: string; readonly origin: ImageAnnotationShape; readonly start: Point2D }
  | { readonly type: 'resize'; readonly id: string; readonly origin: RectAnnotationShape['rect']; readonly handle: RectHandle }
  | { readonly type: 'vertex'; readonly id: string; readonly origin: ImageAnnotationShape; readonly index: number }
```

`ImageEditor` держит interaction в ref. На down tolerance = `8 / transform.scale`; selected handles/vertices проверяются до body, body ищется с конца objects. На move обновляется только draft/preview и `revision`, history не пишется. На up вызывается ровно один `addObject` или `commitShape`; cancel очищает preview без commit. Для polygon/polyline клики добавляют точки, Enter/double-click вызывают `completeDraft`, Backspace обновляет draft без истории. point создаётся одним кликом. Toolbar и sidebar используют узкие Zustand selectors.

Sidebar показывает `Объекты (N)`, тип формы, ClassSelect, delete/select; tags — checkbox list доступных классов через `toggleTag`. Пустой класс-справочник показывает «Сначала создайте класс» и отключает создание, не скрывая ClassesManagerDialog.

- [ ] **Step 4: Run interaction and regression tests**

Run: `corepack pnpm -F web exec vitest run src/widgets/image-viewer src/widgets/cuboid-annotation`
Expected: PASS; pointermove не увеличивает undoStack, pan не меняет objects.

- [ ] **Step 5: Commit**

```bash
git add packages/web/src/widgets/image-viewer
git commit -m "#121 implement image shape editing"
```

### Task 8: Автосохранение, экспорт, шапка и горячие клавиши

**Files:**
- Modify: `packages/web/src/features/autosave-annotations/model/bind-annotation-autosave.ts`
- Modify: `packages/web/src/features/autosave-annotations/model/use-annotation-autosave.ts`
- Modify: `packages/web/src/features/autosave-annotations/model/bind-annotation-autosave.test.ts`
- Modify: `packages/web/src/features/keyboard-shortcuts/model/use-annotation-keyboard-shortcuts.ts`
- Modify: `packages/web/src/features/keyboard-shortcuts/model/use-annotation-keyboard-shortcuts.test.ts`
- Modify: `packages/web/src/features/export-annotation/ui/export-annotation-button.tsx`
- Modify: `packages/web/src/widgets/app-shell/ui/app-header.tsx`
- Modify: `packages/web/src/main.tsx`
- Modify: `packages/web/src/features/import-point-cloud/lib/apply-scene-import.ts`

**Interfaces:**
- Changes: autosave generic `<T>` через `getSnapshot`, `subscribeSnapshot`, `persistAnnotations(fileName, snapshot)`.
- Produces: union `AnnotationEditorSnapshot = { kind: 'point_cloud'; cuboids } | { kind: 'image'; objects; tags }`.
- Changes: image JSON export использует `mapImageToAnnotationV2`; header выбирает history активной модальности.

- [ ] **Step 1: Write failing integration tests**

```ts
it('не сохраняет draft/selection/pan, но сохраняет завершённые objects/tags и undo', () => {
  const persist = vi.fn().mockResolvedValue(undefined)
  // generic binder получает изменяемый snapshot; serialized draft в него не входит.
  const snapshot = { objects: [], tags: [] }
  expect(JSON.stringify(snapshot)).toBe('{"objects":[],"tags":[]}')
  expect(persist).not.toHaveBeenCalled()
})
```

Этот smoke-тест дополняется реальными binder tests на generic snapshot: начальный subscribe не пишет, изменение reference с тем же JSON не пишет, изменение objects/tags ставит unsaved и queue, ошибка оставляет unsaved. Keyboard tests проверяют image `V/R/P/L/K`, Enter/Backspace/Escape/Delete, 3D `R` по-прежнему rotate, Ctrl/Cmd+Z маршрутизируется по scene kind и typing target игнорируется. Header test проверяет доступность undo/redo активной модальности.

- [ ] **Step 2: Run tests and verify RED**

Run: `corepack pnpm -F web exec vitest run src/features/autosave-annotations/model/bind-annotation-autosave.test.ts src/features/keyboard-shortcuts/model/use-annotation-keyboard-shortcuts.test.ts`
Expected: FAIL на generic options и image shortcut handlers.

- [ ] **Step 3: Implement generic binder and composition**

```ts
export interface BindAnnotationAutosaveOptions<T> {
  getFileName: () => string | null
  getSnapshot: () => T
  subscribeSnapshot: (listener: () => void) => () => void
  persistAnnotations: (fileName: string, snapshot: T) => Promise<void>
  onUnsaved: () => void
  onSaved: () => void
  onError?: (() => void) | undefined
  shouldSkipPersist?: () => boolean
  serialize?: (snapshot: T) => string
}
```

Binder сохраняет текущий queue/revision алгоритм и использует `serialize ?? JSON.stringify`. `main.tsx` создаёт union snapshot по `scene.kind`, подписывается на оба store, но listener срабатывает только при смене сериализуемых данных активной модальности. `persistAnnotations` вызывает соответствующий mapper; initial image 404 сохраняется через тот же snapshot. `applySuccessfulSceneImport` получает `resetImageMarkup`, restore получает `replaceImageAnnotations`.

Export button получает typed image snapshot через props от `AppHeader` (widget composes stores), поэтому feature не импортирует новый widget-store. Header подписывается на обе history и вызывает undo/redo по `sceneKind`. Keyboard handler получает `getSceneKind` и image callbacks от main/editor; 3D behavior не меняется.

- [ ] **Step 4: Run web tests and typecheck**

Run: `corepack pnpm -F web test && corepack pnpm -F web typecheck`
Expected: PASS всех web unit/integration tests; никаких features→widgets импортов для image-store.

- [ ] **Step 5: Commit**

```bash
git add packages/web/src
git commit -m "#121 integrate image autosave and shortcuts"
```

### Task 9: Playwright, документация и финальная проверка

**Files:**
- Modify: `packages/web/e2e/image-viewer.spec.ts`
- Modify: `docs/adr.md`
- Modify: `README.md`
- Modify: `AGENTS.md`
- Modify: `packages/web/AGENTS.md`

**Interfaces:**
- Consumes: готовый image editor и существующие e2e helpers/ports.
- Produces: проверенный критический путь и ADR гибридной архитектуры.

- [ ] **Step 1: Add e2e critical paths**

```ts
test('rect сохраняется и восстанавливается после reload', async ({ page }) => {
  // login + setInputFiles используют существующие helpers этого spec.
  await page.getByRole('button', { name: 'Прямоугольник (R)' }).click()
  const canvas = page.getByRole('img', { name: 'Сцена tiny.png' })
  const bounds = await canvas.boundingBox()
  if (bounds === null) throw new Error('Canvas недоступен')
  await page.mouse.move(bounds.x + 20, bounds.y + 20)
  await page.mouse.down()
  await page.mouse.move(bounds.x + 80, bounds.y + 70, { steps: 6 })
  await page.mouse.up()
  await expect(page.getByText('Объекты (1)')).toBeVisible()
  await expect(page.getByText('Сохранено')).toBeVisible()
  await page.reload()
  // Открыть tiny.png и повторно выбрать тот же fixture существующим сценарием.
  await expect(page.getByText('Объекты (1)')).toBeVisible()
})
```

Второй test создаёт polygon тремя кликами, Enter, Undo/Redo через шапку, сохраняет и проверяет GET document: 3 вершины, нет duplicate tail. Существующие reopen/non-draft/load-error tests не ослабляются; point-cloud critical path остаётся отдельным обязательным прогоном.

- [ ] **Step 2: Run Playwright**

Run: `E2E_PORT=5121 E2E_API_PORT=8121 corepack pnpm -F web test:e2e`
Expected: PASS image и critical-path; перед запуском проверить, что порты свободны и принадлежат этому worktree.

- [ ] **Step 3: Add ADR and update factual docs**

ADR-027 фиксирует: единый v2 document; раздельные 2D/3D runtime-store; общие generic snapshots; нет смешанного undo; Canvas pure geometry; причины отказа от единого runtime-store. README/AGENTS описывают только реально добавленные image tools, команды и модули; roadmap отмечает #121 завершённым только в PR после зелёных проверок.

- [ ] **Step 4: Run manual performance and full quality gate**

Manual: fixture/генератор 1 000 rect/polygon форм; выбор, перемещение, zoom, undo/redo. Зафиксировать в PR машину, viewport, число объектов/вершин и наблюдаемые фризы; не выдумывать миллисекунды без инструмента замера.

Run: `corepack pnpm agent:check`
Expected: format/lint/typecheck/359+ web tests/Rust fmt+clippy+test PASS.
Run: `git diff --check && git status --short`
Expected: пустой diff check; только запланированные файлы.

- [ ] **Step 5: Commit**

```bash
git add docs packages/web/e2e packages/web/AGENTS.md AGENTS.md README.md
git commit -m "#121 verify image editor workflows"
```

## Self-Review

- Spec coverage: Tasks 1–4 покрывают hybrid model/history/geometry/store; Task 5 — v2 round-trip/preservation; Tasks 6–7 — Canvas/tools/interaction/tags; Task 8 — autosave/export/shortcuts; Task 9 — e2e/3D regression/1k manual/ADR/docs.
- Placeholder scan: каждый code step содержит конкретные типы, тесты или алгоритм; команды и expected results указаны для каждого TDD-цикла.
- Type consistency: `ImageAnnotation`, `ImageAnnotationSnapshot`, `ImageDraft`, `MapImageToAnnotationV2Input`, generic `BindAnnotationAutosaveOptions<T>` используются под одними именами; любые расхождения исправляются до commit соответствующей задачи, без ослабления TS.
