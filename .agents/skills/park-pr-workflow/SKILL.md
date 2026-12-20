---
name: park-pr-workflow
description: Стандартный workflow ПАРК: issue → ветка <номер>-<slug> → реализация (крупные фичи — через Spec Kit) → agent:check → PR через gh по шаблону. Использовать при любой кодовой задаче («сделай #N», «добавь фичу», «пофикси») и при запросах «оформи PR», «подготовь ветку».
---

# Workflow ПАРК: issue → PR

1. **Issue существует** (или создать с планом). Ветка `<номер>-<slug>` от свежего main: `git checkout -b <номер>-<slug> main` (main предварительно `git pull`).
2. Реализация в scope issue; соседние пакеты не трогать. Для крупных фич — Spec Kit: артефакты `specs/<NNN>-<slug>/` (`spec.md` → `plan.md` → `tasks.md`) через скиллы `.agents/skills/speckit-*`, конституция `.specify/memory/constitution.md`; спека и план одобряются пользователем до кода.
3. **`corepack pnpm agent:check` до зелёного** — машинный definition of done (нужен собранный `@pca/wasm`). Чек-лист PR заполнять честно: пункт про agent:check отмечать только после реального прогона.
4. Push ветки, затем PR через `gh`, **body — файлом** (не inline-экранирование), по `.github/PULL_REQUEST_TEMPLATE.md` с `Closes #N`:
   `gh pr create --title "..." --body-file /tmp/pr-body.md`
5. Дождаться CI (`gh pr checks <N>`), доложить пользователю ссылку на PR.

## Правила, которые форсируются не прозой

- Код — только через PR в main; прямые коммиты в main — docs-правки (`docs:`).
- **Merge — только по явной команде пользователя** и на зелёном CI; до команды PR не мержить.
- Правки, затрагивающие команды/стек/структуру — обновить `README.md` и `AGENTS.md` в том же PR.
- Архитектурные решения — ADR в `docs/adr.md`.
- Артефакты Spec Kit — `specs/<NNN>-<slug>/`; завершённые фичи не переписываются (flow-forward), новое требование — новый каталог. `docs/superpowers/` — исторический архив.
- Внешние действия (push, PR, issues, релизы) — не скрытно, с кратким отчётом.
- Rebase ветки на main перед merge — `--force-with-lease` только в свою ветку, никогда в main. После merge — ветка и worktree удаляются.

## Параллельная работа агентов

Только по согласованию с пользователем: отдельный worktree `.worktrees/<номер>-<slug>`, своя пара `E2E_PORT`/`E2E_API_PORT`, зоны файлов разведены заранее.
