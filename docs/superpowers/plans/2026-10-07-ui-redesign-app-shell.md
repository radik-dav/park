# App-shell UI Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Перевести UI аннотатора на dark-first app-shell (viewer на всё рабочее пространство, header-toolbar, статус-бар, dropzone-overlay) с дизайн-токенами и иконками lucide-react по спеке `docs/superpowers/specs/2026-10-07-ui-redesign-app-shell-design.md` (issue #66).

**Architecture:** Меняется только презентационный слой `packages/web`: семантические токены в `@theme` (Tailwind v4), новые примитивы `shared/ui`, новый widget `app-shell` (header + status bar), viewer получает плавающий toolbar и полноэкранную канву, импорт переписывается на хук + overlay. Сторы, API, автосейв, WASM-парсинг не трогаем.

**Tech Stack:** React 19, TypeScript strict, Tailwind CSS v4 (`@theme inline` + CSS-переменные), Zustand 5, lucide-react, Vitest + Testing Library, Playwright e2e.

## Global Constraints

- Ветка `66-ui-redesign-app-shell` (от `main`); коммиты `#66 <что сделано>` (en); PR в `main` с «Closes #66».
- Каждая задача завершается зелёным `corepack pnpm -F web lint && corepack pnpm -F web typecheck && corepack pnpm -F web test` и коммитом; перед пушем — полный набор проверок (в этой ветке нет ещё скрипта `agent:check` из PR #65, поэтому прогоняем команды явно: `format:check`, `lint`, `typecheck`, `test`, `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`).
- Тексты UI и ошибок — на русском. No `any`. Импорты FSD: `widgets → features → entities → shared`.
- Компоненты используют только семантические токены (`bg-base`, `bg-surface`, `bg-raised`, `border-edge`, `text-fg`, `text-muted`, `bg-accent`, `text-accent-fg`, `text-danger`); прямые `slate-*`/`dark:`-классы в переработанных компонентах запрещены.
- Иконки только из `lucide-react` (размер 14–16 в тулбарах, 40 в empty-state).
- e2e-якоря, которые НЕЛЬЗЯ ломать (используются в `e2e/critical-path.spec.ts`): `h1` «Приложение разметки облаков точек», `#point-cloud-file-input`, текст «Файл успешно загружен», «Точек: N», «Формат: pcd», кнопка «Добавить бокс», heading «Свойства выделенного», `aria-label` «Класс аннотации», fieldset «Позиция (XYZ)», кнопка «Экспорт JSON».
- WASM не пересобираем: `@pca/wasm` уже собран (`packages/wasm/pkg`); парсер не меняется.

---

### Task 1: Дизайн-токены, lucide-react, ADR-008

**Files:**
- Modify: `packages/web/src/index.css`
- Modify: `packages/web/package.json` (через `pnpm add`)
- Modify: `docs/adr.md` (append ADR-008 в конец, перед секцией «Next Steps» секцию не трогаем — просто добавляем в конец файла)

**Interfaces:**
- Produces: утилиты Tailwind `bg-base`, `bg-surface`, `bg-raised`, `border-edge`, `text-fg`, `text-muted`, `bg-accent`, `hover:bg-accent-hover`, `text-accent-fg`, `text-danger`, `ring-accent`, `outline-accent`; зависимость `lucide-react` для всех задач.

- [ ] **Step 1: Установить lucide-react**

Run: `corepack pnpm -F web add lucide-react`
Expected: в `packages/web/package.json` появляется `"lucide-react": "^…"` в `dependencies`.

- [ ] **Step 2: Переписать `packages/web/src/index.css` на токены**

```css
@import 'tailwindcss';

/* Тема по классу на <html> (по умолчанию — тёмная), не по prefers-color-scheme. */
@custom-variant dark (&:where(.dark, .dark *));

/*
 * Семантические дизайн-токены (ADR-008). Компоненты используют только их:
 * bg-base / bg-surface / bg-raised / border-edge / text-fg / text-muted /
 * bg-accent / text-accent-fg / text-danger. Прямые slate-*/dark:-классы
 * в компонентах запрещены.
 */
@theme inline {
  --color-base: var(--pca-base);
  --color-surface: var(--pca-surface);
  --color-raised: var(--pca-raised);
  --color-edge: var(--pca-edge);
  --color-fg: var(--pca-fg);
  --color-muted: var(--pca-muted);
  --color-accent: var(--pca-accent);
  --color-accent-hover: var(--pca-accent-hover);
  --color-accent-fg: var(--pca-accent-fg);
  --color-danger: var(--pca-danger);
}

/* Светлая тема — значения по умолчанию. */
:root {
  --pca-base: #fafafa;
  --pca-surface: #ffffff;
  --pca-raised: #f4f4f5;
  --pca-edge: #e4e4e7;
  --pca-fg: #18181b;
  --pca-muted: #71717a;
  --pca-accent: #059669;
  --pca-accent-hover: #047857;
  --pca-accent-fg: #ffffff;
  --pca-danger: #dc2626;
}

/* Тёмная тема — первичная (стиль Cursor/Linear). */
.dark {
  --pca-base: #0a0a0b;
  --pca-surface: #141417;
  --pca-raised: #1d1d22;
  --pca-edge: #2b2b33;
  --pca-fg: #f4f4f5;
  --pca-muted: #9d9da8;
  --pca-accent: #10b981;
  --pca-accent-hover: #34d399;
  --pca-accent-fg: #052e22;
  --pca-danger: #f87171;
}
```

- [ ] **Step 3: Проверить, что приложение собирается с токенами**

Run: `corepack pnpm -F web build`
Expected: успешная сборка (старое приложение продолжает работать — токены пока никто не использует, прежние классы нетронуты).

- [ ] **Step 4: ADR-008 в конец `docs/adr.md`**

```markdown
---

## ADR-008: App-shell UI (dark-first), дизайн-токены, lucide-react

**Status:** Accepted  
**Date:** 2026-10-07  

### Context
UI MVP собран на разрозненных slate-*/dark:-классах без системы: viewer зажат в узкую полосу,
нет иконок и статус-бара, есть баг контраста disabled-кнопки в тёмной теме. Цель — интерфейс
уровня современных AI-инструментов (Cursor/Linear): viewer как центр рабочего пространства (issue #66).

### Decision
- App-shell: header (toolbar) 48px, viewer на всю область, правая панель 360px (схлопываемая),
  статус-бар 28px; импорт — dropzone-overlay внутри viewer.
- Семантические дизайн-токены в `@theme` (Tailwind v4) поверх CSS-переменных: base/surface/raised/
  edge/fg/muted/accent/accent-hover/accent-fg/danger; тёмная тема первична, переопределяется в `.dark`.
  Прямые slate-*/dark:-классы в компонентах запрещены.
- Иконки — зависимость `lucide-react` (tree-shakeable, стандарт де-факто у AI-инструментов).
- Примитивы в `shared/ui`: Button, IconButton, SegmentedControl, Toolbar, Panel, StatusBar,
  EmptyState, Kbd. Новый widget `app-shell` (AppHeader, AppStatusBar).
- Сторы, схема аннотаций, API и WASM-парсинг не меняются — только презентационный слой.

### Последствия
- Спека: `docs/superpowers/specs/2026-10-07-ui-redesign-app-shell-design.md`.
- e2e критического пути сохраняет якоря (`#point-cloud-file-input`, «Добавить бокс» и пр.).
- Новые UI-зависимости (Radix/shadcn) по-прежнему запрещены без отдельного ADR.
```

- [ ] **Step 5: Проверки и коммит**

Run: `corepack pnpm -F web lint && corepack pnpm -F web typecheck && corepack pnpm -F web test`
Expected: всё зелёное (поведение ещё не менялось).

```bash
git add packages/web/package.json packages/web/src/index.css docs/adr.md pnpm-lock.yaml
git commit -m "#66 Add design tokens, lucide-react and ADR-008"
```

---

### Task 2: shared/ui — Button, IconButton, Kbd

**Files:**
- Create: `packages/web/src/shared/ui/button/button.tsx`
- Create: `packages/web/src/shared/ui/button/button.test.tsx`
- Create: `packages/web/src/shared/ui/button/index.ts`
- Create: `packages/web/src/shared/ui/icon-button/icon-button.tsx`
- Create: `packages/web/src/shared/ui/icon-button/icon-button.test.tsx`
- Create: `packages/web/src/shared/ui/icon-button/index.ts`
- Create: `packages/web/src/shared/ui/kbd/kbd.tsx`
- Create: `packages/web/src/shared/ui/kbd/index.ts`

**Interfaces:**
- Produces: `Button { variant?: 'primary'|'secondary'|'ghost'; size?: 'sm'|'md' }`, `IconButton { label: string; children: ReactNode }`, `Kbd { children: ReactNode }` — используются в Tasks 4–7.

- [ ] **Step 1: Тест Button (красный)**

`packages/web/src/shared/ui/button/button.test.tsx`:

```tsx
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { Button } from './button'

describe('Button', () => {
  it('рендерит текст и обрабатывает клик', () => {
    const onClick = vi.fn()
    render(<Button onClick={onClick}>Нажми</Button>)

    fireEvent.click(screen.getByRole('button', { name: 'Нажми' }))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('primary-вариант использует accent-токены', () => {
    render(<Button variant="primary">Добавить бокс</Button>)

    const button = screen.getByRole('button', { name: 'Добавить бокс' })
    expect(button.className).toContain('bg-accent')
    expect(button.className).toContain('text-accent-fg')
  })

  it('disabled блокирует клик и ставит cursor-not-allowed', () => {
    const onClick = vi.fn()
    render(
      <Button disabled onClick={onClick}>
        Недоступно
      </Button>
    )

    const button = screen.getByRole('button', { name: 'Недоступно' })
    expect(button).toBeDisabled()
    expect(button.className).toContain('disabled:cursor-not-allowed')
    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 2: Прогнать тест — красный**

Run: `corepack pnpm -F web test -- src/shared/ui/button`
Expected: FAIL (модуль `./button` не найден).

- [ ] **Step 3: Реализация Button + barrel**

`packages/web/src/shared/ui/button/button.tsx`:

```tsx
import type { ButtonHTMLAttributes, ReactElement } from 'react'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost'
export type ButtonSize = 'sm' | 'md'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'border-transparent bg-accent text-accent-fg hover:bg-accent-hover',
  secondary: 'border-edge bg-surface text-fg hover:bg-raised',
  ghost: 'border-transparent bg-transparent text-muted hover:bg-raised hover:text-fg',
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'gap-1.5 px-2.5 py-1.5 text-xs',
  md: 'gap-2 px-3.5 py-2 text-sm',
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  type = 'button',
  ...rest
}: ButtonProps): ReactElement {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center rounded-md border font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className ?? ''}`}
      {...rest}
    />
  )
}
```

`packages/web/src/shared/ui/button/index.ts`:

```ts
export { Button } from './button'
export type { ButtonProps, ButtonSize, ButtonVariant } from './button'
```

- [ ] **Step 4: Прогнать тест — зелёный**

Run: `corepack pnpm -F web test -- src/shared/ui/button`
Expected: 3 passed.

- [ ] **Step 5: Тест IconButton (красный)**

`packages/web/src/shared/ui/icon-button/icon-button.test.tsx`:

```tsx
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { IconButton } from './icon-button'

describe('IconButton', () => {
  it('доступен по aria-label и обрабатывает клик', () => {
    const onClick = vi.fn()
    render(
      <IconButton label="Отменить (Ctrl+Z)" onClick={onClick}>
        <svg data-testid="icon" />
      </IconButton>
    )

    const button = screen.getByRole('button', { name: 'Отменить (Ctrl+Z)' })
    expect(screen.getByTestId('icon')).toBeInTheDocument()
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('disabled блокирует клик', () => {
    const onClick = vi.fn()
    render(
      <IconButton label="Повторить" disabled onClick={onClick}>
        <svg />
      </IconButton>
    )

    expect(screen.getByRole('button', { name: 'Повторить' })).toBeDisabled()
  })
})
```

- [ ] **Step 6: Прогнать тест — красный**

Run: `corepack pnpm -F web test -- src/shared/ui/icon-button`
Expected: FAIL (модуль не найден).

- [ ] **Step 7: Реализация IconButton + barrel, Kbd + barrel**

`packages/web/src/shared/ui/icon-button/icon-button.tsx`:

```tsx
import type { ButtonHTMLAttributes, ReactElement, ReactNode } from 'react'

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** aria-label и title (текст + хоткей, например «Отменить (Ctrl+Z)»). */
  label: string
  children: ReactNode
}

export function IconButton({
  label,
  className,
  type = 'button',
  children,
  ...rest
}: IconButtonProps): ReactElement {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-transparent text-muted transition-colors hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40 ${className ?? ''}`}
      {...rest}
    >
      {children}
    </button>
  )
}
```

`packages/web/src/shared/ui/icon-button/index.ts`:

```ts
export { IconButton } from './icon-button'
export type { IconButtonProps } from './icon-button'
```

`packages/web/src/shared/ui/kbd/kbd.tsx`:

```tsx
import type { ReactElement, ReactNode } from 'react'

export function Kbd({ children }: { children: ReactNode }): ReactElement {
  return (
    <kbd className="rounded border border-edge bg-raised px-1.5 py-0.5 font-mono text-[11px] leading-none text-fg">
      {children}
    </kbd>
  )
}
```

`packages/web/src/shared/ui/kbd/index.ts`:

```ts
export { Kbd } from './kbd'
```

- [ ] **Step 8: Проверки и коммит**

Run: `corepack pnpm -F web lint && corepack pnpm -F web typecheck && corepack pnpm -F web test`
Expected: зелёно.

```bash
git add packages/web/src/shared/ui
git commit -m "#66 Add shared/ui primitives: Button, IconButton, Kbd"
```

---

### Task 3: shared/ui — SegmentedControl, Toolbar, Panel, StatusBar, EmptyState

**Files:**
- Create: `packages/web/src/shared/ui/segmented-control/segmented-control.tsx`
- Create: `packages/web/src/shared/ui/segmented-control/segmented-control.test.tsx`
- Create: `packages/web/src/shared/ui/segmented-control/index.ts`
- Create: `packages/web/src/shared/ui/toolbar/toolbar.tsx`
- Create: `packages/web/src/shared/ui/toolbar/index.ts`
- Create: `packages/web/src/shared/ui/panel/panel.tsx`
- Create: `packages/web/src/shared/ui/panel/index.ts`
- Create: `packages/web/src/shared/ui/status-bar/status-bar.tsx`
- Create: `packages/web/src/shared/ui/status-bar/status-bar.test.tsx`
- Create: `packages/web/src/shared/ui/status-bar/index.ts`
- Create: `packages/web/src/shared/ui/empty-state/empty-state.tsx`
- Create: `packages/web/src/shared/ui/empty-state/index.ts`

**Interfaces:**
- Produces: `SegmentedControl<T extends string> { options: { value: T; label: string; icon?: ReactNode }[]; value: T; onChange: (v: T) => void; ariaLabel: string }`, `Toolbar`, `ToolbarDivider`, `Panel`, `StatusBar`, `StatusBarItem`, `EmptyState { icon; title; description?; children? }`.

- [ ] **Step 1: Тест SegmentedControl (красный)**

`packages/web/src/shared/ui/segmented-control/segmented-control.test.tsx`:

```tsx
import { fireEvent, render, screen } from '@testing-library/react'
import { useState, type ReactElement } from 'react'
import { describe, expect, it } from 'vitest'

import { SegmentedControl, type SegmentedControlOption } from './segmented-control'

type Mode = 'translate' | 'rotate' | 'scale'

const OPTIONS: readonly SegmentedControlOption<Mode>[] = [
  { value: 'translate', label: 'Перемещение (G)', icon: <span>T</span> },
  { value: 'rotate', label: 'Вращение (R)', icon: <span>R</span> },
  { value: 'scale', label: 'Масштаб (S)', icon: <span>S</span> },
]

function Harness(): ReactElement {
  const [mode, setMode] = useState<Mode>('translate')
  return (
    <SegmentedControl
      ariaLabel="Режим манипулятора"
      options={OPTIONS}
      value={mode}
      onChange={setMode}
    />
  )
}

describe('SegmentedControl', () => {
  it('переключает значение по клику', () => {
    render(<Harness />)

    const group = screen.getByRole('radiogroup', { name: 'Режим манипулятора' })
    expect(group).toBeInTheDocument()

    const translate = screen.getByRole('radio', { name: 'Перемещение (G)' })
    const rotate = screen.getByRole('radio', { name: 'Вращение (R)' })
    expect(translate).toHaveAttribute('aria-checked', 'true')
    expect(rotate).toHaveAttribute('aria-checked', 'false')

    fireEvent.click(rotate)
    expect(rotate).toHaveAttribute('aria-checked', 'true')
    expect(translate).toHaveAttribute('aria-checked', 'false')
  })
})
```

- [ ] **Step 2: Прогнать тест — красный**

Run: `corepack pnpm -F web test -- src/shared/ui/segmented-control`
Expected: FAIL (модуль не найден).

- [ ] **Step 3: Реализация SegmentedControl + barrel**

`packages/web/src/shared/ui/segmented-control/segmented-control.tsx`:

```tsx
import type { ReactElement, ReactNode } from 'react'

export interface SegmentedControlOption<T extends string> {
  value: T
  /** aria-label и title опции (текст + хоткей, например «Перемещение (G)»). */
  label: string
  icon?: ReactNode
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedControlOption<T>[]
  value: T
  onChange: (value: T) => void
  ariaLabel: string
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: SegmentedControlProps<T>): ReactElement {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="flex items-center gap-0.5">
      {options.map((option) => {
        const isActive = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isActive}
            aria-label={option.label}
            title={option.label}
            onClick={() => {
              onChange(option.value)
            }}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${
              isActive ? 'bg-base text-fg shadow-sm' : 'text-muted hover:bg-base hover:text-fg'
            }`}
          >
            {option.icon}
          </button>
        )
      })}
    </div>
  )
}
```

`packages/web/src/shared/ui/segmented-control/index.ts`:

```ts
export { SegmentedControl } from './segmented-control'
export type { SegmentedControlOption, SegmentedControlProps } from './segmented-control'
```

- [ ] **Step 4: Прогнать тест — зелёный**

Run: `corepack pnpm -F web test -- src/shared/ui/segmented-control`
Expected: 1 passed.

- [ ] **Step 5: Тест StatusBar (красный)**

`packages/web/src/shared/ui/status-bar/status-bar.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { StatusBar, StatusBarItem } from './status-bar'

describe('StatusBar', () => {
  it('рендерит элементы статуса в contentinfo', () => {
    render(
      <StatusBar>
        <StatusBarItem>demo-scene.pcd</StatusBarItem>
        <StatusBarItem>Точек: 5350</StatusBarItem>
      </StatusBar>
    )

    expect(screen.getByRole('contentinfo')).toBeInTheDocument()
    expect(screen.getByText('demo-scene.pcd')).toBeInTheDocument()
    expect(screen.getByText('Точек: 5350')).toBeInTheDocument()
  })
})
```

- [ ] **Step 6: Прогнать тест — красный**

Run: `corepack pnpm -F web test -- src/shared/ui/status-bar`
Expected: FAIL (модуль не найден).

- [ ] **Step 7: Реализация Toolbar, Panel, StatusBar, EmptyState + barrels**

`packages/web/src/shared/ui/toolbar/toolbar.tsx`:

```tsx
import type { HTMLAttributes, ReactElement } from 'react'

export function Toolbar({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement>): ReactElement {
  return (
    <div
      className={`flex items-center gap-1 rounded-lg border border-edge bg-surface/90 p-1 shadow-lg backdrop-blur ${className ?? ''}`}
      {...rest}
    >
      {children}
    </div>
  )
}

export function ToolbarDivider(): ReactElement {
  return <div aria-hidden="true" className="mx-1 h-5 w-px bg-edge" />
}
```

`packages/web/src/shared/ui/toolbar/index.ts`:

```ts
export { Toolbar, ToolbarDivider } from './toolbar'
```

`packages/web/src/shared/ui/panel/panel.tsx`:

```tsx
import type { HTMLAttributes, ReactElement } from 'react'

export function Panel({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLElement>): ReactElement {
  return (
    <aside
      className={`w-full shrink-0 overflow-y-auto border-t border-edge bg-surface p-4 lg:w-90 lg:border-l lg:border-t-0 ${className ?? ''}`}
      {...rest}
    >
      {children}
    </aside>
  )
}
```

`packages/web/src/shared/ui/panel/index.ts`:

```ts
export { Panel } from './panel'
```

`packages/web/src/shared/ui/status-bar/status-bar.tsx`:

```tsx
import type { HTMLAttributes, ReactElement, ReactNode } from 'react'

export function StatusBar({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLElement>): ReactElement {
  return (
    <footer
      className={`flex h-7 shrink-0 items-center gap-4 border-t border-edge bg-surface px-3 text-xs text-muted ${className ?? ''}`}
      {...rest}
    >
      {children}
    </footer>
  )
}

export function StatusBarItem({ children }: { children: ReactNode }): ReactElement {
  return <span className="flex items-center gap-1 whitespace-nowrap">{children}</span>
}
```

`packages/web/src/shared/ui/status-bar/index.ts`:

```ts
export { StatusBar, StatusBarItem } from './status-bar'
```

`packages/web/src/shared/ui/empty-state/empty-state.tsx`:

```tsx
import type { ReactElement, ReactNode } from 'react'

export interface EmptyStateProps {
  icon: ReactNode
  title: string
  description?: string
  children?: ReactNode
}

export function EmptyState({
  icon,
  title,
  description,
  children,
}: EmptyStateProps): ReactElement {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="text-muted">{icon}</div>
      <h2 className="text-sm font-medium text-fg">{title}</h2>
      {description !== undefined ? (
        <p className="max-w-md text-xs text-muted">{description}</p>
      ) : null}
      {children}
    </div>
  )
}
```

`packages/web/src/shared/ui/empty-state/index.ts`:

```ts
export { EmptyState } from './empty-state'
export type { EmptyStateProps } from './empty-state'
```

- [ ] **Step 8: Проверки и коммит**

Run: `corepack pnpm -F web lint && corepack pnpm -F web typecheck && corepack pnpm -F web test`
Expected: зелёно.

```bash
git add packages/web/src/shared/ui
git commit -m "#66 Add shared/ui primitives: SegmentedControl, Toolbar, Panel, StatusBar, EmptyState"
```

---

### Task 4: features/import-point-cloud — хук usePointCloudFileImport + overlay

**Files:**
- Create: `packages/web/src/features/import-point-cloud/model/use-point-cloud-file-import.ts`
- Create: `packages/web/src/features/import-point-cloud/ui/import-point-cloud-overlay.tsx`
- Create: `packages/web/src/features/import-point-cloud/ui/import-point-cloud-overlay.test.tsx`
- Modify: `packages/web/src/features/import-point-cloud/index.ts`
- Delete: `packages/web/src/features/import-point-cloud/ui/import-point-cloud-panel.tsx`
- Note: `main.tsx` ещё импортирует `ImportPointCloudPanel` — временно ломается typecheck до Task 7 (композиция). Чтобы ветка оставалась зелёной, в этой задаче `main.tsx` переключается на новые сущности минимально (импорт хука + overlay на месте старой панели); финальная раскладка — в Task 7.

**Interfaces:**
- Consumes: `Button`, `EmptyState` (Task 3); `parsePointCloudFile`, `useToastStore`, `validatePointCloudFile`, `ImportStatus` (существующие).
- Produces: `usePointCloudFileImport(options): { status, message, isDragOver, inputRef, openFilePicker, handleInputChange, handleDrop, handleDragOver, handleDragLeave }`, `ImportPointCloudOverlay { status, message, onPickFile }` — используются в Task 7 (main.tsx).

- [ ] **Step 1: Тест overlay (красный)**

`packages/web/src/features/import-point-cloud/ui/import-point-cloud-overlay.test.tsx`:

```tsx
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ImportPointCloudOverlay } from './import-point-cloud-overlay'

describe('ImportPointCloudOverlay', () => {
  it('показывает dropzone и кнопку выбора файла', () => {
    render(<ImportPointCloudOverlay status="idle" message={null} onPickFile={vi.fn()} />)

    expect(screen.getByText('Перетащите облако точек сюда')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать файл' }))
  })

  it('показывает ошибку импорта', () => {
    render(
      <ImportPointCloudOverlay
        status="error"
        message="Поддерживаются только файлы .pcd, .ply, .las и .laz"
        onPickFile={vi.fn()}
      />
    )

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Поддерживаются только файлы .pcd, .ply, .las и .laz'
    )
  })

  it('показывает состояние загрузки', () => {
    render(
      <ImportPointCloudOverlay status="loading" message="Загрузка файла..." onPickFile={vi.fn()} />
    )

    expect(screen.getByRole('status')).toHaveTextContent('Загрузка файла...')
  })
})
```

- [ ] **Step 2: Прогнать тест — красный**

Run: `corepack pnpm -F web test -- src/features/import-point-cloud`
Expected: FAIL (модуль `./import-point-cloud-overlay` не найден).

- [ ] **Step 3: Хук usePointCloudFileImport**

`packages/web/src/features/import-point-cloud/model/use-point-cloud-file-import.ts`:

```tsx
import type { PointCloudScene } from '@/entities/point-cloud'
import { parsePointCloudFile } from '@/shared/wasm/point-cloud-parser'
import { useToastStore } from '@/shared/ui/toast'
import { useRef, useState, type ChangeEvent, type DragEvent, type RefObject } from 'react'

import { validatePointCloudFile, type ImportStatus } from './import-state'

function showErrorMessage(message: string): void {
  useToastStore.getState().showToast('error', message)
}

function showSuccessMessage(message: string): void {
  useToastStore.getState().showToast('success', message)
}

export interface UsePointCloudFileImportOptions {
  onSceneParsed: (scene: PointCloudScene, fileName: string) => void
  onImportError?: () => void
}

export interface PointCloudFileImport {
  status: ImportStatus
  message: string | null
  isDragOver: boolean
  inputRef: RefObject<HTMLInputElement | null>
  openFilePicker: () => void
  handleInputChange: (event: ChangeEvent<HTMLInputElement>) => Promise<void>
  handleDrop: (event: DragEvent<HTMLElement>) => Promise<void>
  handleDragOver: (event: DragEvent<HTMLElement>) => void
  handleDragLeave: (event: DragEvent<HTMLElement>) => void
}

export function usePointCloudFileImport({
  onSceneParsed,
  onImportError,
}: UsePointCloudFileImportOptions): PointCloudFileImport {
  const [status, setStatus] = useState<ImportStatus>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const importRequestIdRef = useRef(0)

  async function handleFile(file: File): Promise<void> {
    const validationError = validatePointCloudFile(file)
    if (validationError !== null) {
      setStatus('error')
      setMessage(validationError)
      showErrorMessage(validationError)
      onImportError?.()
      return
    }

    const requestId = ++importRequestIdRef.current
    setStatus('loading')
    setMessage('Загрузка файла...')

    try {
      const scene = await parsePointCloudFile(file)
      if (requestId !== importRequestIdRef.current) {
        return
      }
      onSceneParsed(scene, file.name)
      setStatus('success')
      setMessage('Файл успешно загружен')
      showSuccessMessage('Файл успешно загружен')
    } catch (error: unknown) {
      if (requestId !== importRequestIdRef.current) {
        return
      }
      const messageText =
        error instanceof Error ? error.message : 'Ошибка парсинга файла облака точек'
      setStatus('error')
      setMessage(messageText)
      showErrorMessage(messageText)
      onImportError?.()
    }
  }

  async function handleInputChange(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const selectedFile = event.target.files?.[0]
    if (selectedFile === undefined) {
      return
    }
    await handleFile(selectedFile)
  }

  async function handleDrop(event: DragEvent<HTMLElement>): Promise<void> {
    event.preventDefault()
    setIsDragOver(false)
    const droppedFile = event.dataTransfer.files[0]
    if (droppedFile === undefined) {
      return
    }
    await handleFile(droppedFile)
  }

  function handleDragOver(event: DragEvent<HTMLElement>): void {
    event.preventDefault()
    setIsDragOver(true)
  }

  function handleDragLeave(event: DragEvent<HTMLElement>): void {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return
    }
    setIsDragOver(false)
  }

  function openFilePicker(): void {
    inputRef.current?.click()
  }

  return {
    status,
    message,
    isDragOver,
    inputRef,
    openFilePicker,
    handleInputChange,
    handleDrop,
    handleDragOver,
    handleDragLeave,
  }
}
```

- [ ] **Step 4: Overlay на EmptyState**

`packages/web/src/features/import-point-cloud/ui/import-point-cloud-overlay.tsx`:

```tsx
import { UploadCloud } from 'lucide-react'
import type { ReactElement } from 'react'

import { Button } from '@/shared/ui/button'
import { EmptyState } from '@/shared/ui/empty-state'

import type { ImportStatus } from '../model/import-state'

export interface ImportPointCloudOverlayProps {
  status: ImportStatus
  message: string | null
  onPickFile: () => void
}

export function ImportPointCloudOverlay({
  status,
  message,
  onPickFile,
}: ImportPointCloudOverlayProps): ReactElement {
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center">
      <EmptyState
        icon={<UploadCloud size={40} strokeWidth={1.5} aria-hidden="true" />}
        title="Перетащите облако точек сюда"
        description="Поддерживаемые форматы: ASCII .pcd; .ply — ASCII и binary (little/big-endian), координаты вершин x, y, z; .las и сжатые .laz (LAS 1.0–1.4, laszip)"
      >
        <Button variant="secondary" onClick={onPickFile}>
          Выбрать файл
        </Button>
        {status === 'loading' && message !== null ? (
          <p role="status" className="text-xs text-muted">
            {message}
          </p>
        ) : null}
        {status === 'error' && message !== null ? (
          <p role="alert" className="text-xs text-danger">
            {message}
          </p>
        ) : null}
      </EmptyState>
    </div>
  )
}
```

- [ ] **Step 5: Barrel, удаление панели, временная перекомпоновка main.tsx**

`packages/web/src/features/import-point-cloud/index.ts`:

```ts
export { ImportPointCloudOverlay } from './ui/import-point-cloud-overlay'
export { usePointCloudFileImport } from './model/use-point-cloud-file-import'
export type {
  PointCloudFileImport,
  UsePointCloudFileImportOptions,
} from './model/use-point-cloud-file-import'
```

Удалить `packages/web/src/features/import-point-cloud/ui/import-point-cloud-panel.tsx`.

В `packages/web/src/main.tsx` заменить импорт и использование панели:

```tsx
// было: import { ImportPointCloudPanel } from '@/features/import-point-cloud'
// стало:
import { ImportPointCloudOverlay, usePointCloudFileImport } from '@/features/import-point-cloud'
```

Внутри `App` заменить блок:

```tsx
// было:
//   <ImportPointCloudPanel
//     onSceneParsed={handleSceneParsed}
//     onImportError={handleCloudImportFailed}
//   />
//   <PointCloudViewer />
// стало (временная раскладка до Task 7):
```

```tsx
const fileImport = usePointCloudFileImport({
  onSceneParsed: handleSceneParsed,
  onImportError: handleCloudImportFailed,
})
```

и в JSX:

```tsx
<div
  className="relative min-h-[320px]"
  onDrop={(event) => void fileImport.handleDrop(event)}
  onDragOver={fileImport.handleDragOver}
  onDragLeave={fileImport.handleDragLeave}
>
  <PointCloudViewer />
  {pointCloudSceneData === null ? (
    <ImportPointCloudOverlay
      status={fileImport.status}
      message={fileImport.message}
      onPickFile={fileImport.openFilePicker}
    />
  ) : null}
  <input
    id="point-cloud-file-input"
    ref={fileImport.inputRef}
    type="file"
    accept=".pcd,.ply,.las,.laz"
    className="hidden"
    aria-label="Выбрать файл облака точек"
    onChange={(event) => void fileImport.handleInputChange(event)}
  />
</div>
```

- [ ] **Step 6: Проверки и коммит**

Run: `corepack pnpm -F web lint && corepack pnpm -F web typecheck && corepack pnpm -F web test`
Expected: зелёно (overlay-тесты 3 passed; viewer пока рендерится старым блоком, drag&drop уже работает на контейнере).

```bash
git add packages/web/src/features/import-point-cloud packages/web/src/main.tsx
git commit -m "#66 Rework import to hook + dropzone overlay"
```

---

### Task 5: widgets/app-shell — AppHeader и AppStatusBar

**Files:**
- Create: `packages/web/src/widgets/app-shell/ui/app-header.tsx`
- Create: `packages/web/src/widgets/app-shell/ui/app-status-bar.tsx`
- Create: `packages/web/src/widgets/app-shell/ui/app-status-bar.test.tsx`
- Create: `packages/web/src/widgets/app-shell/index.ts`
- Modify: `packages/web/src/features/theme/ui/theme-toggle-button.tsx` (рестайл на IconButton)
- Modify: `packages/web/src/features/export-annotation/ui/export-annotation-button.tsx` (рестайл на Button ghost + иконка)
- Modify: `packages/web/src/features/autosave-annotations/ui/annotation-save-status.tsx` (токены, компактный вид)

**Interfaces:**
- Consumes: `IconButton`, `ToolbarDivider`, `StatusBar`, `StatusBarItem`, `Button` (Tasks 2–3); сторы `usePointCloudViewerStore`, `useCuboidAnnotationStore`, `useThemeStore`; существующие `ExportAnnotationButton`, `AnnotationSaveStatus`.
- Produces: `AppHeader { isSidebarVisible: boolean; onToggleSidebar: () => void }`, `AppStatusBar` — используются в Task 7 (main.tsx).

- [ ] **Step 1: Тест AppStatusBar (красный)**

`packages/web/src/widgets/app-shell/ui/app-status-bar.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

import { AppStatusBar } from './app-status-bar'

const demoScene = {
  format: 'pcd' as const,
  points: [{ x: 0, y: 0, z: 0 }],
}

describe('AppStatusBar', () => {
  afterEach(() => {
    usePointCloudViewerStore.getState().clearScene()
  })

  it('без сцены показывает заглушку', () => {
    render(<AppStatusBar />)
    expect(screen.getByText('Сцена не загружена')).toBeInTheDocument()
  })

  it('со сценой показывает имя файла, формат и число точек', () => {
    usePointCloudViewerStore.getState().setScene(demoScene, 'demo-scene.pcd')
    render(<AppStatusBar />)

    expect(screen.getByText('demo-scene.pcd')).toBeInTheDocument()
    expect(screen.getByText('Формат: pcd')).toBeInTheDocument()
    expect(screen.getByText('Точек: 1')).toBeInTheDocument()
    expect(screen.getByText('Боксы: 0')).toBeInTheDocument()
  })
})
```

- [ ] **Step 2: Прогнать тест — красный**

Run: `corepack pnpm -F web test -- src/widgets/app-shell`
Expected: FAIL (модуль не найден).

- [ ] **Step 3: Реализация AppHeader, AppStatusBar, barrel**

`packages/web/src/widgets/app-shell/ui/app-header.tsx`:

```tsx
import { PanelRight, PanelRightClose, Redo2, Undo2 } from 'lucide-react'
import type { ReactElement } from 'react'

import { ExportAnnotationButton } from '@/features/export-annotation'
import { ThemeToggleButton } from '@/features/theme'
import { IconButton } from '@/shared/ui/icon-button'
import { ToolbarDivider } from '@/shared/ui/toolbar'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

export interface AppHeaderProps {
  isSidebarVisible: boolean
  onToggleSidebar: () => void
}

export function AppHeader({ isSidebarVisible, onToggleSidebar }: AppHeaderProps): ReactElement {
  const fileName = usePointCloudViewerStore((state) => state.fileName)
  const undo = useCuboidAnnotationStore((state) => state.undo)
  const redo = useCuboidAnnotationStore((state) => state.redo)
  const canUndo = useCuboidAnnotationStore((state) => state.undoStack.length > 0)
  const canRedo = useCuboidAnnotationStore((state) => state.redoStack.length > 0)

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-edge bg-surface px-3">
      <div className="flex min-w-0 items-baseline gap-2">
        <h1 className="truncate text-sm font-semibold">Приложение разметки облаков точек</h1>
        {fileName !== null ? (
          <span className="truncate text-xs text-muted">{fileName}</span>
        ) : null}
      </div>
      <div className="flex items-center gap-1">
        <ExportAnnotationButton />
        <ToolbarDivider />
        <IconButton label="Отменить (Ctrl+Z)" disabled={!canUndo} onClick={undo}>
          <Undo2 size={16} aria-hidden="true" />
        </IconButton>
        <IconButton label="Повторить (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo}>
          <Redo2 size={16} aria-hidden="true" />
        </IconButton>
        <ToolbarDivider />
        <ThemeToggleButton />
        <IconButton
          label={isSidebarVisible ? 'Скрыть панель' : 'Показать панель'}
          aria-pressed={isSidebarVisible}
          onClick={onToggleSidebar}
        >
          {isSidebarVisible ? (
            <PanelRightClose size={16} aria-hidden="true" />
          ) : (
            <PanelRight size={16} aria-hidden="true" />
          )}
        </IconButton>
      </div>
    </header>
  )
}
```

`packages/web/src/widgets/app-shell/ui/app-status-bar.tsx`:

```tsx
import type { ReactElement } from 'react'

import { AnnotationSaveStatus } from '@/features/autosave-annotations'
import { StatusBar, StatusBarItem } from '@/shared/ui/status-bar'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

export function AppStatusBar(): ReactElement {
  const scene = usePointCloudViewerStore((state) => state.scene)
  const fileName = usePointCloudViewerStore((state) => state.fileName)
  const cuboidsCount = useCuboidAnnotationStore((state) => state.cuboids.length)

  return (
    <StatusBar>
      <StatusBarItem>{fileName ?? 'Сцена не загружена'}</StatusBarItem>
      {scene !== null ? (
        <>
          <StatusBarItem>Формат: {scene.format}</StatusBarItem>
          <StatusBarItem>Точек: {scene.points.length}</StatusBarItem>
        </>
      ) : null}
      <StatusBarItem>Боксы: {cuboidsCount}</StatusBarItem>
      <span className="ml-auto">
        <AnnotationSaveStatus />
      </span>
    </StatusBar>
  )
}
```

`packages/web/src/widgets/app-shell/index.ts`:

```ts
export { AppHeader } from './ui/app-header'
export type { AppHeaderProps } from './ui/app-header'
export { AppStatusBar } from './ui/app-status-bar'
```

- [ ] **Step 4: Рестайл ThemeToggleButton, ExportAnnotationButton, AnnotationSaveStatus**

`packages/web/src/features/theme/ui/theme-toggle-button.tsx`:

```tsx
import { Moon, Sun } from 'lucide-react'
import type { ReactElement } from 'react'

import { IconButton } from '@/shared/ui/icon-button'

import { useThemeStore } from '../model/use-theme-store'

const LABELS = {
  dark: 'Светлая тема',
  light: 'Тёмная тема',
} as const

export function ThemeToggleButton(): ReactElement {
  const theme = useThemeStore((state) => state.theme)
  const toggleTheme = useThemeStore((state) => state.toggleTheme)

  return (
    <IconButton label={LABELS[theme]} aria-pressed={theme === 'dark'} onClick={toggleTheme}>
      {theme === 'dark' ? (
        <Sun size={16} aria-hidden="true" />
      ) : (
        <Moon size={16} aria-hidden="true" />
      )}
    </IconButton>
  )
}
```

`packages/web/src/features/export-annotation/ui/export-annotation-button.tsx` — меняется только разметка кнопки (логика `handleExport` и импорты сторов без изменений):

```tsx
import { Download } from 'lucide-react'
// ...остальные импорты без изменений, плюс:
import { Button } from '@/shared/ui/button'

// в JSX вместо <button>:
  return (
    <Button variant="ghost" size="sm" onClick={handleExport} disabled={disabled}>
      <Download size={14} aria-hidden="true" />
      Экспорт JSON
    </Button>
  )
```

`packages/web/src/features/autosave-annotations/ui/annotation-save-status.tsx` — компактный вид для статус-бара:

```tsx
import type { ReactElement } from 'react'

import { useAnnotationSaveStatusStore } from '../model/use-annotation-save-status-store'

const STATUS_LABELS = {
  saved: 'Сохранено',
  unsaved: 'Несохранённые изменения',
} as const

export function AnnotationSaveStatus(): ReactElement | null {
  const status = useAnnotationSaveStatusStore((state) => state.status)

  if (status === 'idle') {
    return null
  }

  return (
    <p role="status" className={status === 'saved' ? 'text-xs text-muted' : 'text-xs text-fg'}>
      {STATUS_LABELS[status]}
    </p>
  )
}
```

- [ ] **Step 5: Проверки и коммит**

Run: `corepack pnpm -F web lint && corepack pnpm -F web typecheck && corepack pnpm -F web test`
Expected: зелёно (AppStatusBar 2 passed; main.tsx пока не использует AppHeader/AppStatusBar — это Task 7).

```bash
git add packages/web/src/widgets/app-shell packages/web/src/features/theme packages/web/src/features/export-annotation packages/web/src/features/autosave-annotations
git commit -m "#66 Add app-shell widget: AppHeader, AppStatusBar; restyle theme/export/save-status"
```

---

### Task 6: Viewer — полноэкранная канва + ViewerToolbar

**Files:**
- Modify: `packages/web/src/widgets/point-cloud-viewer/ui/point-cloud-viewer.tsx`
- Create: `packages/web/src/widgets/point-cloud-viewer/ui/viewer-toolbar.tsx`
- Create: `packages/web/src/widgets/point-cloud-viewer/ui/viewer-toolbar.test.tsx`
- Modify: `packages/web/src/widgets/point-cloud-viewer/index.ts`

**Interfaces:**
- Consumes: `Toolbar`, `ToolbarDivider`, `Button`, `SegmentedControl` (Tasks 2–3); `useCuboidAnnotationStore`, `TransformControlMode` (существующие).
- Produces: `ViewerToolbar { disabled: boolean; onAddCuboid: () => void }` — используется в Task 7 (main.tsx); `PointCloudViewer` без props, занимает `h-full w-full`.

- [ ] **Step 1: Тест ViewerToolbar (красный)**

`packages/web/src/widgets/point-cloud-viewer/ui/viewer-toolbar.test.tsx`:

```tsx
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'

import { ViewerToolbar } from './viewer-toolbar'

describe('ViewerToolbar', () => {
  afterEach(() => {
    useCuboidAnnotationStore.getState().setTransformMode('translate')
  })

  it('переключает режим манипулятора через сегмент-контрол', () => {
    render(<ViewerToolbar disabled={false} onAddCuboid={vi.fn()} />)

    fireEvent.click(screen.getByRole('radio', { name: 'Вращение (R)' }))
    expect(useCuboidAnnotationStore.getState().transformMode).toBe('rotate')

    fireEvent.click(screen.getByRole('radio', { name: 'Масштаб (S)' }))
    expect(useCuboidAnnotationStore.getState().transformMode).toBe('scale')
  })

  it('вызывает onAddCuboid по кнопке «Добавить бокс»', () => {
    const onAddCuboid = vi.fn()
    render(<ViewerToolbar disabled={false} onAddCuboid={onAddCuboid} />)

    fireEvent.click(screen.getByRole('button', { name: 'Добавить бокс' }))
    expect(onAddCuboid).toHaveBeenCalledTimes(1)
  })

  it('disabled без сцены', () => {
    render(<ViewerToolbar disabled onAddCuboid={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Добавить бокс' })).toBeDisabled()
  })
})
```

- [ ] **Step 2: Прогнать тест — красный**

Run: `corepack pnpm -F web test -- src/widgets/point-cloud-viewer`
Expected: FAIL (модуль `./viewer-toolbar` не найден).

- [ ] **Step 3: Реализация ViewerToolbar**

`packages/web/src/widgets/point-cloud-viewer/ui/viewer-toolbar.tsx`:

```tsx
import { Move3d, Plus, Rotate3d, Scale3d } from 'lucide-react'
import type { ReactElement } from 'react'

import { Button } from '@/shared/ui/button'
import { SegmentedControl, type SegmentedControlOption } from '@/shared/ui/segmented-control'
import { Toolbar, ToolbarDivider } from '@/shared/ui/toolbar'
import { useCuboidAnnotationStore, type TransformControlMode } from '@/widgets/cuboid-annotation'

const MODE_OPTIONS: readonly SegmentedControlOption<TransformControlMode>[] = [
  { value: 'translate', label: 'Перемещение (G)', icon: <Move3d size={14} aria-hidden="true" /> },
  { value: 'rotate', label: 'Вращение (R)', icon: <Rotate3d size={14} aria-hidden="true" /> },
  { value: 'scale', label: 'Масштаб (S)', icon: <Scale3d size={14} aria-hidden="true" /> },
]

export interface ViewerToolbarProps {
  disabled: boolean
  onAddCuboid: () => void
}

export function ViewerToolbar({ disabled, onAddCuboid }: ViewerToolbarProps): ReactElement {
  const transformMode = useCuboidAnnotationStore((state) => state.transformMode)
  const setTransformMode = useCuboidAnnotationStore((state) => state.setTransformMode)

  return (
    <div className="absolute left-3 top-3 z-10">
      <Toolbar>
        <Button variant="primary" size="sm" disabled={disabled} onClick={onAddCuboid}>
          <Plus size={14} aria-hidden="true" />
          Добавить бокс
        </Button>
        <ToolbarDivider />
        <SegmentedControl
          ariaLabel="Режим манипулятора"
          options={MODE_OPTIONS}
          value={transformMode}
          onChange={setTransformMode}
        />
      </Toolbar>
    </div>
  )
}
```

- [ ] **Step 4: Прогнать тест — зелёный**

Run: `corepack pnpm -F web test -- src/widgets/point-cloud-viewer`
Expected: 3 passed.

- [ ] **Step 5: Viewer — полноэкранная канва без инфо-блоков**

В `packages/web/src/widgets/point-cloud-viewer/ui/point-cloud-viewer.tsx`:

1. Удалить импорт `ExportAnnotationButton` (кнопка переехала в AppHeader в Task 5).
2. Заменить ранний return и финальный return на единую разметку (эффект уже корректно выходит при `sceneData === null` — mount div должен существовать всегда):

```tsx
  return (
    <div className="relative h-full min-h-[320px] w-full bg-[#0f1115]">
      <div ref={mountRef} className="absolute inset-0" />
    </div>
  )
```

(Фон канвы `#0f1115` совпадает с `threeScene.background` — тёмный в обеих темах, это осознанное решение: 3D-вьюпорт всегда тёмный, как в Cursor/Blender.)

3. Удалить из разметки `<section>`, заголовок «Просмотр облака точек», строки «Формат: …», «Точек: …», подсказку про мышь и `<ExportAnnotationButton />` (формат/точки теперь в AppStatusBar).

`packages/web/src/widgets/point-cloud-viewer/index.ts`:

```ts
export { PointCloudViewer } from './ui/point-cloud-viewer'
export { ViewerToolbar } from './ui/viewer-toolbar'
export type { ViewerToolbarProps } from './ui/viewer-toolbar'
export { usePointCloudViewerStore } from './model/use-point-cloud-viewer-store'
```

- [ ] **Step 6: Проверки и коммит**

Run: `corepack pnpm -F web lint && corepack pnpm -F web typecheck && corepack pnpm -F web test`
Expected: зелёно.

```bash
git add packages/web/src/widgets/point-cloud-viewer
git commit -m "#66 Full-area viewer canvas with floating ViewerToolbar"
```

---

### Task 7: Сайдбар на Panel + композиция app-shell в main.tsx

**Files:**
- Modify: `packages/web/src/widgets/cuboid-annotation/ui/cuboid-annotation-sidebar.tsx`
- Modify: `packages/web/src/widgets/cuboid-annotation/ui/cuboid-annotation-list-panel.tsx`
- Modify: `packages/web/src/features/keyboard-shortcuts/ui/keyboard-shortcuts-hint.tsx`
- Modify: `packages/web/src/shared/ui/toast/toast-viewport.tsx`
- Modify: `packages/web/src/shared/ui/error-boundary/error-boundary.tsx`
- Modify: `packages/web/src/main.tsx`

**Interfaces:**
- Consumes: всё из Tasks 1–6.
- Produces: финальная композиция приложения; сайдбар без кнопок «Добавить бокс»/«Отменить»/«Повторить», без `<select>` режимов и без `AnnotationSaveStatus` (всё переехало).

- [ ] **Step 1: Сайдбар на Panel и токены**

В `cuboid-annotation-sidebar.tsx`:

- Удалить: импорты `AnnotationSaveStatus`, `MODE_LABELS`/`select`-fieldset, кнопки undo/redo (`canUndo`/`canRedo`/`undo`/`redo` больше не читаются), кнопку «Добавить бокс» (`handleAddCuboid`, `createDefaultCuboid` импорт не нужен), проп `pointCloudScene` больше не нужен — упростить сигнатуру до `CuboidAnnotationSidebar()` без пропсов.
- Корневой элемент заменить на `Panel`:

```tsx
import { Panel } from '@/shared/ui/panel'
import { KeyboardShortcutsHint } from '@/features/keyboard-shortcuts'

// ...

  return (
    <Panel aria-labelledby="cuboid-annotation-toolbar-heading" className="space-y-4">
      <h2 id="cuboid-annotation-toolbar-heading" className="text-sm font-semibold">
        Cuboid аннотации ({cuboidsCountLabel})
      </h2>
      <CuboidAnnotationListPanel />
      {selectedCuboid !== undefined ? (
        <div className="space-y-3 border-t border-edge pt-3 text-sm">
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted">
            Свойства выделенного
          </h3>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Класс
            <input
              type="text"
              value={selectedCuboid.className}
              onChange={handleClassInput}
              className="rounded border border-edge bg-base px-2 py-1 font-normal text-fg focus-visible:outline-2 focus-visible:outline-accent"
              aria-label="Класс аннотации"
            />
          </label>

          <NumericTripleField
            label="Позиция (XYZ)"
            values={selectedCuboid.position}
            onChange={(axisIndex, raw) => {
              handleNumericChange('position', axisIndex, raw)
            }}
          />
          <NumericTripleField
            label="Размер / масштаб (SX SY SZ)"
            values={selectedCuboid.scale}
            onChange={(axisIndex, raw) => {
              handleNumericChange('scale', axisIndex, raw)
            }}
          />
          <EulerDegreesField cuboidAnnotation={selectedCuboid} />
        </div>
      ) : null}
      <KeyboardShortcutsHint />
    </Panel>
  )
```

- В `NumericTripleField` и `EulerDegreesField` заменить классы: `text-slate-500 dark:text-slate-400` → `text-muted`; инпуты `rounded border border-slate-300 bg-white px-1 py-0.5 font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100` → `rounded border border-edge bg-base px-1 py-0.5 font-mono text-fg focus-visible:outline-2 focus-visible:outline-accent`.

- [ ] **Step 2: Список аннотаций на токены + иконка удаления**

В `cuboid-annotation-list-panel.tsx`:

- Заголовок: `text-sm font-medium text-slate-700 dark:text-slate-300` → `text-xs font-medium uppercase tracking-wide text-muted`.
- Пустое состояние: `text-slate-500 dark:text-slate-400` → `text-muted`.
- Кнопка строки: `hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-emerald-500 dark:hover:bg-slate-800` → `hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent`; выделенная: `border border-emerald-500 bg-emerald-50 dark:border-emerald-500 dark:bg-emerald-950` → `border border-accent bg-raised`; невыделенная: `border border-transparent`.
- Тексты: `text-slate-700 dark:text-slate-300` → `text-fg`; `text-slate-600 dark:text-slate-300` → `text-muted`.
- Кнопка удаления → `IconButton` с иконкой:

```tsx
import { Trash2 } from 'lucide-react'

import { IconButton } from '@/shared/ui/icon-button'

// в JSX вместо текстовой кнопки «Удалить»:
<IconButton
  label={`Удалить аннотацию ${item.id}`}
  className="self-center hover:text-danger"
  onClick={(evt) => {
    handleRemove(item.id, evt)
  }}
>
  <Trash2 size={14} aria-hidden="true" />
</IconButton>
```

(Тип обработчика `handleRemove` меняется на `ReactMouseEvent<HTMLButtonElement>` — сигнатура уже такая.)

- [ ] **Step 3: Подсказка хоткеев на Kbd и токены**

`packages/web/src/features/keyboard-shortcuts/ui/keyboard-shortcuts-hint.tsx`:

```tsx
import type { ReactElement } from 'react'

import { Kbd } from '@/shared/ui/kbd'

const SHORTCUTS: readonly { keys: string; description: string }[] = [
  { keys: 'N', description: 'новый бокс' },
  { keys: 'Delete', description: 'удалить выбранный бокс' },
  { keys: 'G', description: 'перемещение' },
  { keys: 'R', description: 'вращение' },
  { keys: 'S', description: 'масштабирование' },
  { keys: 'Esc', description: 'снять выделение' },
  { keys: 'Ctrl+Z', description: 'отменить' },
  { keys: 'Ctrl+Shift+Z', description: 'повторить' },
]

export function KeyboardShortcutsHint(): ReactElement {
  return (
    <section
      className="space-y-2 border-t border-edge pt-3"
      aria-label="Горячие клавиши"
      data-testid="keyboard-shortcuts-hint"
    >
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted">Горячие клавиши</h3>
      <ul className="space-y-1 text-xs text-muted">
        {SHORTCUTS.map((shortcut) => (
          <li key={shortcut.keys} className="flex items-center gap-2">
            <Kbd>{shortcut.keys}</Kbd>
            <span>{shortcut.description}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
```

- [ ] **Step 4: Toast и ErrorBoundary на токены**

В `toast-viewport.tsx` заменить `KIND_STYLES`:

```tsx
const KIND_STYLES = {
  error: 'border-danger/40 bg-surface text-danger',
  success: 'border-accent/40 bg-surface text-fg',
  info: 'border-edge bg-surface text-fg',
} as const satisfies Record<ToastKind, string>
```

В `error-boundary.tsx` (fallback-разметка внизу файла) заменить по маппингу: `bg-slate-100 dark:bg-slate-950` → `bg-base`; `bg-white dark:bg-slate-900` → `bg-surface`; `border-slate-*` → `border-edge`; `text-slate-900/dark:text-slate-100` → `text-fg`; `text-slate-500/600 dark:text-slate-400` → `text-muted`; `text-red-*` → `text-danger`; все `dark:`-префиксы удалить.

- [ ] **Step 5: main.tsx — финальная композиция app-shell**

Хук `fileImport` уже объявлен в `App` на Task 4 (`const fileImport = usePointCloudFileImport({...})`) — здесь используется он же.

Заменить return в `App` (и убрать старый header с текстовыми кнопками; `ThemeToggleButton` импорт из main больше не нужен — он в AppHeader):

```tsx
import { AppHeader, AppStatusBar } from '@/widgets/app-shell'
import { PointCloudViewer, ViewerToolbar, usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'
// CuboidAnnotationSidebar — как раньше, но без пропса pointCloudScene

// ...

  function handleAddCuboid(): void {
    const scene = usePointCloudViewerStore.getState().scene
    useCuboidAnnotationStore.getState().addCuboid(createDefaultCuboid(scene))
  }

  const [isSidebarVisible, setIsSidebarVisible] = useState(true)

  return (
    <main className="flex h-screen flex-col bg-base text-fg">
      <AppHeader
        isSidebarVisible={isSidebarVisible}
        onToggleSidebar={() => {
          setIsSidebarVisible((visible) => !visible)
        }}
      />
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div
          className={`relative min-w-0 flex-1 ${fileImport.isDragOver ? 'ring-2 ring-inset ring-accent' : ''}`}
          onDrop={(event) => void fileImport.handleDrop(event)}
          onDragOver={fileImport.handleDragOver}
          onDragLeave={fileImport.handleDragLeave}
        >
          <PointCloudViewer />
          <ViewerToolbar disabled={pointCloudSceneData === null} onAddCuboid={handleAddCuboid} />
          {pointCloudSceneData === null ? (
            <ImportPointCloudOverlay
              status={fileImport.status}
              message={fileImport.message}
              onPickFile={fileImport.openFilePicker}
            />
          ) : null}
          <input
            id="point-cloud-file-input"
            ref={fileImport.inputRef}
            type="file"
            accept=".pcd,.ply,.las,.laz"
            className="hidden"
            aria-label="Выбрать файл облака точек"
            onChange={(event) => void fileImport.handleInputChange(event)}
          />
        </div>
        {isSidebarVisible ? <CuboidAnnotationSidebar /> : null}
      </div>
      <AppStatusBar />
    </main>
  )
```

Также в main.tsx удалить: старый `<header>` с кнопкой «Скрыть панель» и `ThemeToggleButton`; обёртки `max-w-[1920px]`, `space-y-4`; вызов `<CuboidAnnotationSidebar pointCloudScene={...}>` заменён на вызов без пропсов. `createDefaultCuboid` импорт уже есть (используется в shortcutHandlers) — переиспользовать в `handleAddCuboid`.

- [ ] **Step 6: Проверки и коммит**

Run: `corepack pnpm -F web lint && corepack pnpm -F web typecheck && corepack pnpm -F web test`
Expected: зелёно (включая прежние тесты sidebar/list/hint — они опираются на aria-label и testid, которые сохранены).

```bash
git add packages/web/src
git commit -m "#66 Compose app-shell in main; restyle sidebar, list, shortcuts hint, toast"
```

---

### Task 8: e2e, документация, финальные проверки, PR

**Files:**
- Modify (если потребуется): `packages/web/e2e/critical-path.spec.ts`
- Modify: `packages/web/AGENTS.md`
- Modify: `AGENTS.md` (корень)
- Modify: `README.md` (только если описание UI устарело)

- [ ] **Step 1: Прогнать e2e критический путь**

Run: `corepack pnpm -F web test:e2e`
Expected: PASS без правок (все якоря сохранены: `#point-cloud-file-input`, «Файл успешно загружен» теперь приходит toast'ом, «Точек: 5350»/«Формат: pcd» — в статус-баре, «Добавить бокс» — в ViewerToolbar, «Экспорт JSON» — в header). Если какой-то ассерт падает на строгом режиме (дубликат текста) — сузить локатор до статус-бара/toast'а, а не менять продуктовые тексты.

- [ ] **Step 2: Скриншот-проверка обеих тем**

Запустить dev-сервер, снять скриншоты тёмной и светлой темы (1600×950) Playwright-скриптом, визуально убедиться: viewer на всю область, header/статус-бар видимы, disabled-кнопка «Добавить бокс» контрастна в тёмной теме, dropzone по центру. Dev-сервер после проверки остановить.

- [ ] **Step 3: Обновить `packages/web/AGENTS.md`**

- В блоке FSD добавить `widgets/app-shell` (AppHeader, AppStatusBar) и примитивы `shared/ui` (button, icon-button, segmented-control, toolbar, panel, status-bar, empty-state, kbd).
- В «Соглашения» добавить: «UI использует только семантические токены из `@theme` (`src/index.css`, ADR-008): bg-base/surface/raised, border-edge, text-fg/muted, accent. Прямые slate-*/dark:-классы запрещены. Иконки — только lucide-react.»

- [ ] **Step 4: Обновить корневой `AGENTS.md` и README**

- Корневой `AGENTS.md`, раздел «Архитектура», строка `packages/web`: дополнить «FSD: `entities/`, `features/`, `widgets/` (вкл. `app-shell`), `shared/` (вкл. `shared/ui` примитивы, ADR-008)».
- `README.md`: если есть описание интерфейса/скриншоты — привести в соответствие (app-shell, тёмная тема первична); если нет — не трогать.

- [ ] **Step 5: Полный набор проверок перед пушем**

Run из корня: `corepack pnpm format:check && corepack pnpm lint && corepack pnpm typecheck && corepack pnpm test && corepack pnpm -F web test:e2e && cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
Expected: всё зелёное.

- [ ] **Step 6: Push и PR**

```bash
git add packages/web/AGENTS.md AGENTS.md README.md packages/web/e2e
git commit -m "#66 Update e2e and agent docs for app-shell UI"
git push -u origin 66-ui-redesign-app-shell
gh pr create --title "#66 App-shell UI redesign (dark-first, tokens, lucide-react)" --body "Closes #66" # + заполнить чек-лист шаблона
```

Expected: PR создан, CI (web/rust/build) зелёный.
