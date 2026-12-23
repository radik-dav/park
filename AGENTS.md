# AGENTS.md — ПАРК / PARK

Контекст для AI-агентов (Codex, Kimi, Claude Code, Zed, Gemini CLI и др.).
Канонические файлы: этот файл (корень) и `packages/*/AGENTS.md`. Не дублировать содержимое
в других файлах-инструкциях — они ссылаются сюда.

**ПАРК** — «Платформа аннотирования и разметки контента». Self-hosted: 3D-кубоиды для облаков точек, 2D-редактор изображений на Canvas (rect/polygon/polyline/point и теги), две роли (owner/annotator), одна сцена за раз.
Нейминг `@pca/*`, `pca-api`/`pca-wasm`, `PCA_*`-env, `pca.db` — осознанно сохранённые legacy-идентификаторы (ребрендинг #135 не переименовывал контракты); новые идентификаторы именуем под ПАРК, старые не трогаем без отдельного решения.
Обмен аннотациями — JSON по схеме v2 (запись): `docs/annotation-schema-v2.md` + `docs/schemas/pca-annotation.v2.schema.json`; схема v1 поддерживается для чтения.

## Скиллы, агенты, хуки

Многошаговые повторяющиеся процедуры закодированы как скиллы в `.agents/skills/<name>/SKILL.md` — читать перед соответствующей работой:

- `park-release` — резка релиза (тег на зелёном main, GHCR, GitHub Release, Trivy-гейт, перестановка тега).
- `park-perf-benchmark` — perf-замеры по протоколу #108.
- `park-pr-workflow` — issue → ветка → agent:check → PR.
- `park-schema-change` — правка схемы аннотаций v2 (сквозной чек-лист).
- `park-security-audit` — pre-merge/pre-release и полный security-аудит: секреты, зависимости, auth/authz, web/API, CI/CD и GitHub-настройки.

Spec Kit — процесс для крупных фич: конституция `.specify/memory/constitution.md`, шаблоны и скрипты `.specify/`, скиллы `.agents/skills/speckit-*/SKILL.md` (ставятся `specify` CLI, вручную не редактировать; интеграция `codex` кладёт их в общий `.agents/skills`). В чате Codex — `$speckit-specify` → `$speckit-plan` → `$speckit-tasks` → `$speckit-implement` → `$speckit-converge` (опционально `$speckit-clarify` / `$speckit-checklist` / `$speckit-analyze`), в других агентах — их синтаксис из `SKILL.md`. Установка CLI: `uv tool install specify-cli`; активная фича — `.specify/feature.json` (machine-local, gitignored).

Сабагенты (роли для делегирования) — `.agents/agents/<name>.md`. Не гонять всех на каждый PR: звать по таблице.

| Агент | Когда звать |
| --- | --- |
| `reviewer` | Обязательное ревью свежим взглядом перед merge (находки Critical/Important/Minor, без правок кода). |
| `qa-engineer` | Анализ тестового покрытия изменений, дизайн тест-кейсов, классификация багов P0–P4, предрелизный QA-чек-лист. |
| `test-writer` | TDD-контур: написать unit/e2e-тесты по требованиям/спеке (граничные случаи, ветки ошибок). |
| `contract-checker` | Любые изменения на границах контрактов: схема v2, API web↔api, WASM ADR-022/024, SSE ADR-013, env, auth ADR-020. |
| `tech-lead` | Крупные фичи, спорные PR, сомнения в направлении: соответствие ADR/roadmap, scope-дисциплина, техдолг; вердикт GO/условия/NO-GO. |
| `release-manager` | Исполняет скилл park-release. |
| `perf-runner` | Исполняет скилл park-perf-benchmark. |
| `security-auditor` | Pre-merge при изменениях auth/env/API/зависимостей/Docker/Actions, pre-release и периодический аудит; исполняет `park-security-audit`, без правок кода. |

Хуки Codex — `.cursor/hooks.json` + `.cursor/hooks/` (гард деструктивных команд и push в main: запрос подтверждения). Git-хук `.husky/commit-msg` валидирует формат сообщений (`#<issue> …` / `docs: …`). Отдельные IDE-правила не дублируем — каноник этот файл и `packages/*/AGENTS.md`.

## Quick Start

```bash
corepack pnpm install
corepack pnpm -F wasm build    # обязателен перед первым запуском UI и после правок парсера
corepack pnpm dev              # UI: http://localhost:5173

# backend (отдельный терминал)
cd packages/api && cargo run --bin pca-api   # API: http://localhost:8080
```

## Архитектура (текущее состояние)

- **packages/web** (`@pca/web`) — React 19 + Vite 8 + TS (strict) + Zustand 5 + Three.js. FSD: `entities/`, `features/`, `widgets/`, `shared/`; корневой App — `src/main.tsx`. Подробности: `packages/web/AGENTS.md`.
- **packages/shared** (`@pca/shared`) — TS-константы (`MAX_POINT_CLOUD_FILE_SIZE_BYTES` = 512 МБ, `POINT_CLOUD_OVERVIEW_POINT_BUDGET` = 2M точек).
- **packages/wasm** (`pca-wasm`) — Rust → WASM (wasm-pack). Парсинг `.pcd` (ASCII), `.ply` (ASCII/binary LE+BE), `.las`/`.laz` (LAS 1.0–1.4, laszip). Экспорт: `parse_point_cloud(fileName, bytes): { format, positions: Float32Array, overviewPositions: Float32Array, lodNodes }` — бинарный контракт (ADR-022), плоский интерлив x,y,z без serde-объектов; `overviewPositions` — обзорный октри-LOD ≤ бюджета (ADR-024, пустой для сцен ≤ бюджета), `lodNodes` — иерархия progressive LOD через structured clone (ADR-029). Подробности: `packages/wasm/AGENTS.md`.
- **packages/api** (`pca-api`) — axum 0.8 + sqlx (SQLite и PostgreSQL, ADR-031). `POST /api/annotations`, `GET /api/annotations/{scene_id}`, `GET /api/scenes`, `DELETE /api/scenes/{id}`; backend выбирается по `DATABASE_URL` (`sqlite:`, `postgres://` или `postgresql://`). SQLite-миграции — `packages/api/migrations/`, применяются при подключении; PostgreSQL-миграции — `packages/api/migrations-postgres/`, применяются только отдельным `postgres-migrate`, встроенные классы — одноразовым `postgres-seed-defaults`. Импорт старых JSON в SQLite — `cargo run -p pca-api --bin import-storage`. Rust workspace, к pnpm не подключён — запуск через `cargo run`. Подробности: `packages/api/AGENTS.md`.

## Команды

| Команда                                                | Назначение                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `corepack pnpm dev`                                    | dev-сервер UI                                                                                                                                                                                                                                                                                               |
| `corepack pnpm build`                                  | сборка WASM + web                                                                                                                                                                                                                                                                                           |
| `corepack pnpm typecheck` / `lint` / `test` / `format` | проверки веб-части                                                                                                                                                                                                                                                                                          |
| `corepack pnpm test:e2e`                               | e2e Playwright (критический путь); нужен собранный `@pca/wasm`, при первом запуске — `corepack pnpm -F web exec playwright install chromium`. Порты переопределяются `E2E_PORT` (dev, дефолт 5173) и `E2E_API_PORT` (API, дефолт 8091) — при параллельных прогонах каждому агенту выдавать свою пару портов |
| `corepack pnpm agent:check`                            | **обязательная самопроверка перед PR**: format:check + lint + typecheck + test + cargo fmt/clippy/test одной командой (нужен собранный `@pca/wasm`)                                                                                                                                                         |
| `cargo test --workspace`                               | Rust-тесты (api + wasm) на прежнем SQLite-пути                                                                                                                                                                                                                                                              |
| `PCA_TEST_POSTGRES_URL=postgres://park:park@localhost:5432/park_test cargo test -p pca-api --features postgres-tests --tests` | дополнительный обязательный прогон общих HTTP/repository contracts на PostgreSQL; тестовая БД disposable                         |
| `cargo clippy --workspace --all-targets`               | линт Rust                                                                                                                                                                                                                                                                                                   |
| `cargo fmt --all --check`                              | форматирование Rust                                                                                                                                                                                                                                                                                         |

## CI и pre-commit

- **CI** (`.github/workflows/ci.yml`): на push в `main` и PR — job'ы `web` (lint+typecheck+test+e2e Playwright, требует предварительной сборки WASM: vitest и dev-сервер резолвят `@pca/wasm`), `rust` (fmt+clippy `-D warnings`+SQLite/PostgreSQL tests с PostgreSQL service), `build` (полная wasm+web сборка).
- **Релизы** (`.github/workflows/release.yml`): по тегу `v*` — образ API (`docker/api.Dockerfile`) в GHCR `ghcr.io/radik-dav/park` (теги `X.Y.Z`, `X.Y`, `latest`) + GitHub Release с авто-changelog (`generate_release_notes`). **Когда резать:** после закрытия вехи или крупной пачки фич — минорный тег (`v0.X.0`), после фиксов — патч (`v0.X.Y`); тег ставится на зелёный `main` (CI прошёл), аннотированный `git tag -a vX.Y.Z -m ...`, затем `git push origin vX.Y.Z`. Релизы не должны застаиваться: если последний тег отстаёт от `main` на веху и более — предложить пользователю выпустить новый.
- **Pre-commit**: husky (корень) + lint-staged (`packages/web`) — `eslint --fix` + `prettier --write` по стадированным файлам. lint-staged на v15: системный git 2.18, v17 требует ≥2.32.
- **npm-автообновления** (`.github/workflows/npm-update.yml`, issue #176): по понедельникам (после захода dependabot) обновляет npm-зависимости `packages/web` до latest minor/patch (`npm-check-updates --target minor`) и открывает PR веткой `auto/npm-minor-patch`. Аналог dependabot-группы `npm-minor-patch`: бот по npm падает в hosted-окружении GitHub (`ERR_PNPM_NO_MATURE_MATCHING_VERSION`), поэтому группа воспроизводится workflow'ом. Majors не трогает. Пустой diff — PR не создаётся.

## Workflow репозитория

- Одна issue = одна ветка `<номер>-<slug>` → PR в `main` → merge (квитирование «Closes #N» в PR).
- Коммит-месседжи: `#<issue> <что сделано>` (en); docs-правки без issue — `docs: <что>`.
- Правки, затрагивающие описанное в `README.md` (команды, стек, структура), обновлять в том же PR.
- **Merge в `main` — только по явной команде пользователя** и только при зелёном CI. Прямые коммиты в `main` — только docs-правки (`docs:`), код — всегда через PR.
- Перед merge — код-ревью (свежий взгляд отдельного агента/пользователя); замечания Critical/Important закрываются до merge.
- Крупные фичи идут через Spec Kit: артефакты в `specs/<NNN>-<slug>/` (`spec.md` → `plan.md` → `tasks.md`), конституция — `.specify/memory/constitution.md`; спека и план одобряются пользователем до реализации; архитектурные решения — ADR в `docs/adr.md`. Каталог `specs/` нумеруется Spec Kit независимо от ветки `<номер>-<slug>` (git-расширение Spec Kit не используется). Модель хранения — flow-forward: завершённые каталоги остаются историческим контрактом, новое требование — новый каталог. `docs/superpowers/` — read-only архив спек и планов до миграции.
- Параллельная работа агентов (только по согласованию с пользователем): каждый агент — в своём `git worktree` под `.worktrees/<номер>-<slug>` от свежего `main`, со своей парой `E2E_PORT`/`E2E_API_PORT`; зоны файлов разводить заранее, общие файлы (типы, ADR, perf-док) — ожидать конфликтов при ребейзе. После merge worktree и ветки удаляются.
- Rebase feature-ветки на свежий `main` перед merge; push после ребейза — только `--force-with-lease` в свою ветку, никогда в `main`.

## Безопасность агентных действий

- Не коммитить секреты и окружение (`.env`, токены); `.env.example` — единственный коммитимый env-файл. `HF_TOKEN` и пароли — только backend, никогда во frontend/логи/PR.
- Деструктивные операции (удаление данных `storage/`, `git reset --hard`, `git clean -fd`, удаление веток/worktree с незакоммиченными изменениями, drop/reset БД) — только после явного подтверждения пользователя.
- Не менять CI, pre-commit хуки, lint/tsconfig-правила и зависимости без необходимости задачи; ослабление проверок (удаление тестов, `allow`/`skip` ради зелёного CI) запрещено — фиксить причину.
- PR оформлять через `gh` (body — файлом, не inline-экранированием); внешние действия (push, PR, issues, релизы) не выполнять мимо пользователя скрытно — кратко сообщать, что сделано.

## Критичные правила

1. Парсинг облаков точек — только через WASM (`packages/wasm`), никогда в чистом JS.
2. FSD-импорты однонаправленные: `widgets → features → entities → shared`; слои не импортируют «соседей» вверх.
3. Новые фичи согласовываются с ADR в `docs/adr.md`.
4. Тексты UI и пользовательские сообщения об ошибках — на русском.
5. Экспорт/импорт аннотаций — строго по схеме v2 (запись), v1 (чтение с миграцией в памяти).
6. Rust: clippy без warnings, `cargo fmt` обязателен (проверяется CI).
7. No `any` в TypeScript.

### Как правила форсируются (не полагаться на прозу)

- **Перед PR** агент обязан прогнать `corepack pnpm agent:check` до зелёного — это машинный definition of done.
- `unwrap()`/`expect()` в прод-коде Rust запрещены workspace-lints (`[workspace.lints.clippy]` в корневом `Cargo.toml`); в тестах — явный `#![allow(clippy::unwrap_used, clippy::expect_used)]` в тестовом модуле.
- `fetch()` вне `features/*/api` и импорт пакетов вне стека (TanStack Query, React Router, Potree) запрещены правилами `no-restricted-globals`/`no-restricted-imports` в `packages/web/eslint.config.mjs`.
- No `any` / no non-null assertion `!` форсируются `typescript-eslint` `strictTypeChecked`.
- PR оформляется по шаблону `.github/PULL_REQUEST_TEMPLATE.md`; чек-лист в нём обязателен.

## Env

- Backend: `DATABASE_URL` (по умолчанию `sqlite:./storage/pca.db`; PostgreSQL — `postgres://`/`postgresql://`), `PORT` (8080), `ANNOTATION_REVISION_LIMIT` (по умолчанию 50; 0 = безлимит), `STORAGE_PATH` (по умолчанию `./storage`; `clouds/` — кеш облаков), `HF_TOKEN` (опционально), `PCA_OWNER_USERNAME`/`PCA_OWNER_PASSWORD` (bootstrap owner при первом старте; при пустой БД требуется непустой пароль; пароль не логируется), `PCA_CORS_ORIGINS` (CORS-allowlist через запятую; дефолт `http://localhost:5173, http://127.0.0.1:5173`; также Origin-allowlist для cookie-mutations), `PCA_AUTH_COOKIE_SECURE` (Secure-флаг сессионной cookie; дефолт `true`, `false` — только явный HTTP LAN), `PCA_SQLITE_BUSY_TIMEOUT_MS` (ожидание занятой SQLite при конкурентных записях, мс; дефолт 5000), `PCA_MAX_CLOUD_FILE_SIZE_BYTES` (лимит размера импортируемого с HuggingFace файла, байт; дефолт 512 МБ). PostgreSQL требует предварительных `postgres-migrate` и fresh-install `postgres-seed-defaults`; Compose override использует `POSTGRES_PASSWORD` и one-shot `postgres-init`.
- Frontend: `VITE_ANNOTATION_API_BASE_URL` (в dev по умолчанию `http://localhost:8080`, в проде — относительный `/api`).

## Аутентификация (ADR-020, ADR-030)

Все endpoints, кроме `POST /api/auth/login`, требуют сессию (в выбранном SQLite/PostgreSQL backend, TTL 30 дней): web и API-клиенты — HttpOnly-cookie `park_session` (SameSite=Strict, Secure по умолчанию; login возвращает только `{user}`; Bearer и legacy-токен `pca.auth.token` удалены без переходного периода, #149). Cookie-mutations проверяют Origin по строгому `PCA_CORS_ORIGINS` (logout исключён); все `/api/auth/*` — `Cache-Control: no-store`; конфиг — `SecurityConfig` (`PCA_AUTH_COOKIE_SECURE=false` — единственный HTTP-mode). Роли: `owner` (всё + `GET/POST /api/users`) и `annotator`. Авторство аннотаций проставляет сервер (`export.annotator` из сессии). Web: вызовы API только через `apiFetch` (`shared/api/api-client.ts`, `credentials: 'include'`), экран логина — `features/auth`. Шов под OIDC заложен (`users.external_subject`, nullable `password_hash`). Cookie общая для портов одного hostname — параллельные инстансы разводить по hostname/браузерным профилям.

## Review workflow (ADR-021)

У сцены статус разметки: `draft` → `in_review` → `approved` (отклонение/переоткрытие → `draft`). Annotator отправляет на ревью; owner принимает, отклоняет (комментарий обязателен) и переоткрывает. Любое сохранение не-draft сцены в той же транзакции сбрасывает статус в `draft` (авто-событие в истории). Endpoints: `POST /api/scenes/{id}/status`, `GET /api/scenes/{id}/review-events`; web — `features/review-workflow`.

## Производительность больших облаков (M7, ADR-022/023/024/029)

- Бинарный контракт WASM↔JS (ADR-022): `Float32Array` позиций, JS-owned transferable, без serde-объектов.
- Парсинг — в выделенном Web Worker (ADR-023): `shared/wasm/point-cloud-parser.ts` — фасад (singleton, пересоздание после terminate/error), протокол — `worker-protocol.ts`, чтение `file.stream()` с этапным прогрессом (reading → parsing), отмена через `worker.terminate()`, результат zero-copy (transfer обоих буферов). Fallback без Worker — прежний синхронный путь (jsdom).
- Обзорный LOD (ADR-024): октри в `packages/wasm/src/overview.rs` (стратифицированная выборка ≤ `POINT_CLOUD_OVERVIEW_POINT_BUDGET`, waterfilling-раздача квот, детерминизм, bbox обзора = полному).
- Progressive refinement (ADR-029, #116): `lodNodes` ссылаются на диапазоны одного переупорядоченного `positions`; viewer после первого overview-кадра выбирает camera-dependent front ≤ 2M render-точек, а GPU LRU хранит ≤ 4M. Измерение идёт через CPU nearest-search по полным диапазонам октри; скрытый полный `THREE.Points` остаётся только в legacy-overview fallback. Подробности — `packages/wasm/AGENTS.md` и `packages/web/AGENTS.md`.
- Замеры — `docs/perf-benchmark.md` (протокол #108: генератор сцен `packages/web/scripts/generate-perf-scenes.mjs`, медиана 3 прогонов, строки «до/после» по каждой перф-задаче).

## Roadmap (НЕ реализовано — не описывать как текущее)

План развития ведётся вехами M5–M11 в GitHub Issues (M1–M4 закрыты):

| Веха                                                  | Тема                                                                                                                                                        |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [M5](https://github.com/radik-dav/park/milestone/5)   | Надёжность и качество базы (undo/redo, e2e, релизы) — сделано                                                                                               |
| [M6](https://github.com/radik-dav/park/milestone/6)   | Сцены и хранение: SQLite (#42), реестр сцен (#43), валидация документов (#44), ревизии (#45) — сделано                                                      |
| [M7](https://github.com/radik-dav/park/milestone/7)   | Производительность: benchmark (#108), бинарный контракт (#109), worker-парсинг (#110), обзорный LOD (#111), progressive refinement (#116) — сделано                   |
| [M8](https://github.com/radik-dav/park/milestone/8)   | Импорт с HuggingFace — сделано: backend #50, SSE #51, UI #52                                                                                                |
| [M9](https://github.com/radik-dav/park/milestone/9)   | Классы с цветами (#53), экспорт KITTI (#56) и nuScenes (#57) — сделано                                                                                      |
| [M10](https://github.com/radik-dav/park/milestone/10) | Multi-user (#58), review workflow (#59) — сделано                                                                                                           |
| [M11](https://github.com/radik-dav/park/milestone/11) | Universal 2D Core: схема v2 + backend (#119), image viewer (#120), 2D-редактор (#121), экспорт COCO/YOLO (#122) — сделано                                   |

Не реализовано сейчас: другие модальности и типы аннотаций кроме cuboid и image rect/polygon/polyline/point/tags, OIDC/OAuth (шов `users.external_subject` заложен), Potree, CQRS.

## Credential security gate

E2E запускаются только через `corepack pnpm test:e2e` или `perf:run`: runner генерирует
временный пароль и отдельное хранилище, маскирует вывод и удаляет артефакты после выхода.
Не включать trace/screenshots/video/HTML-отчёты и не переиспользовать работающий API.
Перед коммитом нужен Gitleaks; `scripts/check-credential-policy.py` проверяется
локальным хуком, CI и release. Новая БД без PCA_OWNER_PASSWORD должна отклоняться,
существующий owner при перезапуске не меняется. Пароли не передавать аргументами команд.
