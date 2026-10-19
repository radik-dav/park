# План: review workflow — статусы, аппрувы, история (issue #59)

**Spec:** `docs/superpowers/specs/2026-10-19-review-workflow-design.md` (Approved)
**Date:** 2026-10-19

## Task 1 — API: миграция 0007 + домен

- Миграция `packages/api/migrations/0007_scene_review.sql`:
  `ALTER TABLE scenes ADD COLUMN status TEXT NOT NULL DEFAULT 'draft'
  CHECK (status IN ('draft','in_review','approved'))`;
  `scene_review_events` (id PK, scene_id FK→scenes ON DELETE CASCADE,
  from_status TEXT NULL, to_status TEXT NOT NULL, actor_id INTEGER NOT NULL
  REFERENCES users, comment TEXT NULL, auto INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL); индекс `(scene_id, id DESC)`.
- `domain/review.rs`: `SceneStatus { Draft, InReview, Approved }` (parse/as_str,
  snake_case), `ReviewEvent { id, from_status, to_status, actor, comment, auto,
  created_at }`, `ReviewEventActor { id, username }`.
- Юниты домена: parse/as_str round-trip, отвергаем мусор.

## Task 2 — API: порт и реализация

- `application/repository.rs` (или `application/review.rs`): методы
  `set_scene_status(scene_id, from, to, actor_id, comment, auto)` —
  UPDATE scenes + INSERT event в одной транзакции, ошибка
  `InvalidTransition` если текущий статус ≠ ожидаемому from;
  `list_review_events(scene_id)` (DESC);
  `SceneSummaryRow += status` (list_scenes, download/import-ответы).
- Реализация в `infrastructure/sqlite.rs`; `RepositoryError += InvalidTransition`.
- Юниты sqlite: переход пишет событие; гонка/неверный from → InvalidTransition
  без события; история DESC; cascade при delete_scene; статус в SceneSummary.

## Task 3 — API: автосброс в save_annotations

- В транзакции upsert-документа: если scenes.status ≠ 'draft' →
  UPDATE status='draft' + INSERT авто-событие (actor = user.id, auto=1).
- Ответ `POST /api/annotations` += `sceneStatus` (статус после сохранения).
- Интеграционный тест: approved-сцена + POST → 200, статус draft,
  событие auto=1; draft-сцена + POST → событий нет.

## Task 4 — API: endpoints статуса и истории

- `api/handlers/review.rs`:
  `POST /api/scenes/{id}/status` `{ to, comment? }` — граф переходов из спеки
  §3 (роли: draft→in_review все; approved/reject/reopen — owner),
  400 reject без comment, 403 роль, 404 сцена, 422 недопустимый переход;
  ответ 201 `{ status, event }`.
  `GET /api/scenes/{id}/review-events` → `{ events: [...] }` (camelCase наружу).
- Роутер + регистрация handler-модуля.
- Интеграционные тесты `tests/review_api.rs`: полный цикл
  draft→in_review→approved; annotator не может approve (403);
  reject без комментария (400); reject с комментарием → draft + событие;
  approved→draft owner (переоткрытие); недопустимый draft→draft (422);
  история содержит actor.username; 401 без токена.

## Task 5 — Web: модель и API-модуль

- `entities/scene` (или scene-library model): `SceneSummary += status:
  SceneStatus`, тип `'draft'|'in_review'|'approved'`.
- `features/review-workflow/`: `api/review-api.ts` (setSceneStatus,
  fetchReviewEvents через apiFetch), `model/use-review-store.ts`
  (текущий статус сцены редактора, история, действия), `lib/transitions.ts`
  (доступные действия по {status, role} — чистая функция, юниты).
- `annotation-api.ts`: тип ответа save += `sceneStatus`; autosave-store
  обновляет review-store при автосбросе (статус из ответа).
- Тесты: transitions-матрица (роль × статус → действия), review-api,
  обновление статуса из ответа автосейва.

## Task 6 — Web: UI

- `StatusBadge` (shared/ui или features/review-workflow/ui): draft muted /
  in_review accent / approved success, RU-подписи («Черновик», «На ревью»,
  «Принята»).
- Библиотека: бейдж в строке сцены (scene-library page).
- Шапка редактора: бейдж + кнопки действий по `transitions(status, role)`;
  отклонение — диалог с textarea (обязательно) по паттерну confirm-dialog;
  «История статусов» — диалог со списком событий (дата, actor, переход,
  комментарий, пометка «авто»).
- Тесты: бейдж, кнопки по ролям, диалог reject (блокировка без комментария),
  рендер истории.

## Task 7 — e2e и доки

- e2e: после логина owner — отправить сцену на ревью и аппрувнуть через UI
  (расширить critical-path или отдельный review.spec; owner может всё,
  annotator-сценарий — юнитами).
- ADR-021 (статус на сцене, автосброс в транзакции сохранения, граф и роли,
  отказ от статуса-на-ревизии и роли reviewer сейчас).
- README (review workflow в «Возможности»/интерфейс), AGENTS.md root/api/web
  (статусы, endpoint, features/review-workflow).

## Task 8 — проверки и PR

- `cargo clippy --workspace --all-targets -- -D warnings`, `cargo fmt`,
  `cargo test --workspace`; `corepack pnpm agent:check`;
  `E2E_PORT=5174 corepack pnpm -F web test:e2e`.
- Коммиты `#59 api:` / `#59 web:` / `#59 docs:`; push;
  PR `feat: review workflow (статусы, аппрувы, история) (#59)`, `Closes #59`;
  CI; мерж по команде.
