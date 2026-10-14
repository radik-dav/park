# Scenes Registry Implementation Plan

> **For agentic workers:** план исполняется inline в текущей сессии (сабагенты запрещены клиентской инструкцией). Шаги используют checkbox (`- [ ]`). Каждый таск завершается зелёными проверками и коммитом.

**Goal:** Реестр сцен — `GET /api/scenes`, `DELETE /api/scenes/{id}` и экран библиотеки в UI — по спеке `docs/superpowers/specs/2026-10-13-scenes-registry-design.md` (issue #43).

**Architecture:** Backend: расширение `AnnotationRepository` (list_scenes/delete_scene) + миграция 0002 (`object_count`). Frontend: переключение экранов `library | editor` через zustand (без роутера), виджет `scene-library`, фичи `open-scene`/`delete-scene`, `ConfirmDialog` в shared/ui.

**Tech Stack:** Rust (axum 0.8, sqlx 0.8), React 19 + zustand 5 + Tailwind v4 (семантические токены), lucide-react.

## Global Constraints

- Rust: clippy `-D warnings`, `cargo fmt`; не `unwrap()`/`expect()` в прод-коде; ошибки пользователя на русском.
- TS: strict, no `any`; FSD: `widgets → features → entities → shared`; серверные вызовы только в `features/*/api`.
- UI: только семантические токены (`bg-base` и пр.), иконки lucide-react; тексты на русском.
- Осторожно с `*/` внутри CSS-комментариев (закрывает их досрочно — баг из #66).
- Проверки прогонять отдельными командами перед коммитом; не маскировать exit code пайпами.
- Коммит-месседжи: `#43 <что сделано>` (en).
- Обратная совместимость: `/api/annotations` без изменений; e2e якоря (`#point-cloud-file-input`) сохранить.

---

### Task 1 (backend): миграция 0002, object_count в save, SceneSummary, list_scenes/delete_scene

**Files:**
- Create: `packages/api/migrations/0002_scene_object_count.sql`
- Modify: `packages/api/src/domain/scene.rs` (+ `SceneSummary`)
- Modify: `packages/api/src/application/repository.rs` (+ методы трейта)
- Modify: `packages/api/src/infrastructure/sqlite.rs` (save пишет object_count; реализации list/delete; тесты)
- Test: юнит-тесты в `infrastructure/sqlite.rs` (mod tests)

**Interfaces:**
- Produces: `domain::scene::SceneSummary` (serde camelCase); трейт `+= list_scenes() -> Result<Vec<SceneSummary>, RepositoryError>`, `delete_scene(id: i64) -> Result<(), RepositoryError>` (NotFound). Task 2 (handlers) использует их.

- [ ] **Step 1: `packages/api/migrations/0002_scene_object_count.sql`**

```sql
-- Число объектов аннотаций — чтобы список сцен не парсил JSON (issue #43).
ALTER TABLE annotation_documents ADD COLUMN object_count INTEGER NOT NULL DEFAULT 0;
```

- [ ] **Step 2: `SceneSummary` в `packages/api/src/domain/scene.rs` (добавить после `SceneMeta`)**

```rust
/// Строка реестра сцен для `GET /api/scenes`.
/// `source` — шов под server-side источники (сейчас всегда `local-file`).
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneSummary {
    pub id: i64,
    pub scene_key: String,
    pub file_name: String,
    pub format: String,
    pub source: String,
    pub object_count: i64,
    pub updated_at: String,
}

/// Источник облака сцены; сейчас единственный — локальный файл пользователя.
pub const SCENE_SOURCE_LOCAL_FILE: &str = "local-file";
```

- [ ] **Step 3: методы трейта в `packages/api/src/application/repository.rs`**

В `use` добавить `crate::domain::scene::SceneSummary;` и в трейт после `load`:

```rust
    /// Список сцен реестра (сортировка: updated_at DESC).
    async fn list_scenes(&self) -> Result<Vec<SceneSummary>, RepositoryError>;
    /// Удаляет сцену и её документ аннотаций (NotFound, если сцены нет).
    async fn delete_scene(&self, id: i64) -> Result<(), RepositoryError>;
```

- [ ] **Step 4: `save` в `infrastructure/sqlite.rs` пишет object_count**

После `let document_json = ...` добавить:

```rust
        let object_count = document
            .get("objects")
            .and_then(Value::as_array)
            .map_or(0, |objects| objects.len() as i64);
```

И заменить третий запрос (annotation_documents) на:

```rust
        sqlx::query(
            "INSERT INTO annotation_documents (scene_id, document, revision, object_count, updated_at)
             VALUES (?1, ?2, 1, ?3, ?4)
             ON CONFLICT(scene_id) DO UPDATE SET
                 document = excluded.document,
                 revision = annotation_documents.revision + 1,
                 object_count = excluded.object_count,
                 updated_at = excluded.updated_at",
        )
        .bind(scene_id)
        .bind(&document_json)
        .bind(object_count)
        .bind(&now)
        .execute(&mut *tx)
        .await?;
```

- [ ] **Step 5: реализации list/delete в `impl AnnotationRepository for SqliteAnnotationRepository`**

```rust
    async fn list_scenes(&self) -> Result<Vec<SceneSummary>, RepositoryError> {
        let rows: Vec<(i64, String, String, String, i64, String)> = sqlx::query_as(
            "SELECT s.id, s.scene_key, s.file_name, s.format,
                    COALESCE(d.object_count, 0), s.updated_at
             FROM scenes s
             LEFT JOIN annotation_documents d ON d.scene_id = s.id
             ORDER BY s.updated_at DESC",
        )
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(
                |(id, scene_key, file_name, format, object_count, updated_at)| SceneSummary {
                    id,
                    scene_key,
                    file_name,
                    format,
                    source: SCENE_SOURCE_LOCAL_FILE.to_string(),
                    object_count,
                    updated_at,
                },
            )
            .collect())
    }

    async fn delete_scene(&self, id: i64) -> Result<(), RepositoryError> {
        let mut tx = self.pool.begin().await?;

        sqlx::query("DELETE FROM annotation_documents WHERE scene_id = ?1")
            .bind(id)
            .execute(&mut *tx)
            .await?;

        let result = sqlx::query("DELETE FROM scenes WHERE id = ?1")
            .bind(id)
            .execute(&mut *tx)
            .await?;

        if result.rows_affected() == 0 {
            tx.rollback().await?;
            return Err(RepositoryError::NotFound);
        }

        tx.commit().await?;
        Ok(())
    }
```

В `use` добавить `SCENE_SOURCE_LOCAL_FILE, SceneSummary` из `crate::domain::scene`.

- [ ] **Step 6: тесты в mod tests (sqlite.rs)**

```rust
    fn sample_document_with_objects(relative_path: &str, object_count: usize) -> Value {
        json!({
            "formatVersion": "1.0.0",
            "scene": {
                "id": relative_path,
                "name": relative_path,
                "sourcePointCloud": { "relativePath": relative_path, "format": "pcd" },
                "metadata": { "lengthUnit": "m", "upAxis": "z" }
            },
            "objects": (0..object_count).map(|index| json!({ "id": format!("cuboid-{index}") })).collect::<Vec<_>>()
        })
    }

    #[tokio::test]
    async fn list_scenes_returns_saved_scenes_with_object_count() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        repo.save(&sample_document_with_objects("alpha.pcd", 2))
            .await
            .expect("save alpha");
        repo.save(&sample_document_with_objects("beta.pcd", 5))
            .await
            .expect("save beta");

        let scenes = repo.list_scenes().await.expect("list");

        assert_eq!(scenes.len(), 2);
        let alpha = scenes.iter().find(|s| s.scene_key == "alpha.pcd").expect("alpha");
        assert_eq!(alpha.object_count, 2);
        assert_eq!(alpha.source, "local-file");
        assert_eq!(alpha.file_name, "alpha.pcd");
        let beta = scenes.iter().find(|s| s.scene_key == "beta.pcd").expect("beta");
        assert_eq!(beta.object_count, 5);
    }

    #[tokio::test]
    async fn delete_scene_removes_scene_and_document() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        repo.save(&sample_document("gone.pcd")).await.expect("save");
        let scenes = repo.list_scenes().await.expect("list");
        let id = scenes[0].id;

        repo.delete_scene(id).await.expect("delete");

        assert!(repo.list_scenes().await.expect("list").is_empty());
        let error = repo.load("gone.pcd").await.expect_err("must fail");
        assert!(matches!(error, RepositoryError::NotFound));
    }

    #[tokio::test]
    async fn delete_unknown_scene_returns_not_found() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        let error = repo.delete_scene(42).await.expect_err("must fail");

        assert!(matches!(error, RepositoryError::NotFound));
    }
```

- [ ] **Step 7: проверки и коммит**

Run отдельно: `cargo fmt --all`; затем `cargo fmt --all --check`; затем `cargo clippy --workspace --all-targets -- -D warnings`; затем `cargo test --workspace`.
Expected: зелёные (integration-тесты annotations_api не ломаются: схема пересоздаётся с 0002 автоматически, контракт не менялся).

```bash
git add packages/api/migrations packages/api/src/domain packages/api/src/application packages/api/src/infrastructure
git commit -m "#43 Add object_count migration, SceneSummary, list/delete scenes in repository"
```

---

### Task 2 (backend): handlers /api/scenes + маршруты + CORS DELETE + integration-тесты

**Files:**
- Create: `packages/api/src/api/handlers/scenes.rs`
- Modify: `packages/api/src/api/handlers/mod.rs` (+ `pub mod scenes;`)
- Modify: `packages/api/src/api/mod.rs` (маршруты + `Method::DELETE` в CORS)
- Modify: `packages/api/Cargo.toml` ([[test]] scenes_api)
- Test: `packages/api/tests/scenes_api.rs`

**Interfaces:**
- Consumes: `AnnotationRepository::list_scenes/delete_scene`, `SceneSummary` (Task 1).

- [ ] **Step 1: `packages/api/src/api/handlers/scenes.rs`**

```rust
use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};

use crate::{AppState, api::errors::ApiError, domain::scene::SceneSummary};

pub async fn list_scenes(
    State(state): State<AppState>,
) -> Result<Json<Vec<SceneSummary>>, ApiError> {
    let scenes = state.repo.list_scenes().await?;

    Ok(Json(scenes))
}

pub async fn delete_scene(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    state.repo.delete_scene(id).await?;

    Ok(StatusCode::NO_CONTENT)
}
```

- [ ] **Step 2: `packages/api/src/api/handlers/mod.rs`**

```rust
pub mod annotations;
pub mod scenes;
```

(проверить текущее содержимое — вероятно, там только `pub mod annotations;`)

- [ ] **Step 3: `packages/api/src/api/mod.rs`**

В allow_methods добавить DELETE: `.allow_methods([Method::GET, Method::POST, Method::DELETE])`.
В Router добавить маршруты:

```rust
        .route("/api/scenes", get(handlers::scenes::list_scenes))
        .route(
            "/api/scenes/{id}",
            axum::routing::delete(handlers::scenes::delete_scene),
        )
```

(`delete` импортировать в `routing::{...}` или через `axum::routing::delete` — выбрать единый стиль: добавить `delete` в существующий `use axum::routing::{get, post}`.)

- [ ] **Step 4: `[[test]]` в `packages/api/Cargo.toml`**

```toml
[[test]]
name = "scenes_api"
path = "tests/scenes_api.rs"
```

- [ ] **Step 5: `packages/api/tests/scenes_api.rs`**

```rust
// Интеграционные тесты реестра сцен: unwrap/expect допустимы.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use serde_json::{Value, json};
use tempfile::tempdir;
use tower::ServiceExt;

async fn test_app(dir: &tempfile::TempDir) -> axum::Router {
    let url = format!("sqlite:{}", dir.path().join("test.db").display());
    pca_api::build_app(&url).await.expect("build app")
}

fn sample_document(relative_path: &str, object_count: usize) -> Value {
    json!({
        "formatVersion": "1.0.0",
        "scene": {
            "id": relative_path,
            "name": relative_path,
            "sourcePointCloud": { "relativePath": relative_path, "format": "pcd" },
            "metadata": { "lengthUnit": "m", "upAxis": "z" }
        },
        "objects": (0..object_count).map(|index| json!({ "id": format!("cuboid-{index}") })).collect::<Vec<_>>()
    })
}

async fn post_document(app: &axum::Router, document: &Value) {
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .body(Body::from(document.to_string()))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK, "POST должен успешно сохранить документ");
}

async fn get_scenes(app: &axum::Router) -> Vec<Value> {
    let response = app
        .clone()
        .oneshot(
            Request::get("/api/scenes").body(Body::empty()).expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = to_bytes(response.into_body(), usize::MAX).await.expect("body");
    serde_json::from_slice(&bytes).expect("json list")
}

#[tokio::test]
async fn get_scenes_returns_empty_list_initially() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;

    let scenes = get_scenes(&app).await;

    assert!(scenes.is_empty(), "ожидался пустой реестр: {scenes:?}");
}

#[tokio::test]
async fn get_scenes_lists_saved_scenes_with_fields() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;

    post_document(&app, &sample_document("alpha.pcd", 2)).await;
    post_document(&app, &sample_document("beta.pcd", 3)).await;

    let scenes = get_scenes(&app).await;

    assert_eq!(scenes.len(), 2);
    let alpha = scenes
        .iter()
        .find(|scene| scene["sceneKey"] == "alpha.pcd")
        .expect("alpha");
    assert_eq!(alpha["fileName"], "alpha.pcd");
    assert_eq!(alpha["format"], "pcd");
    assert_eq!(alpha["source"], "local-file");
    assert_eq!(alpha["objectCount"], 2);
    assert!(alpha["id"].is_i64());
    assert!(alpha["updatedAt"].as_str().is_some_and(|value| !value.is_empty()));
}

#[tokio::test]
async fn delete_scene_removes_scene_and_annotations() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;

    post_document(&app, &sample_document("gone.pcd", 1)).await;
    let scenes = get_scenes(&app).await;
    let id = scenes[0]["id"].as_i64().expect("id");

    let delete_response = app
        .clone()
        .oneshot(
            Request::delete(format!("/api/scenes/{id}"))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(delete_response.status(), StatusCode::NO_CONTENT);

    assert!(get_scenes(&app).await.is_empty(), "сцена должна исчезнуть из реестра");

    let annotations_response = app
        .oneshot(
            Request::get("/api/annotations/gone.pcd")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(
        annotations_response.status(),
        StatusCode::NOT_FOUND,
        "аннотации удалённой сцены должны возвращать 404"
    );
}

#[tokio::test]
async fn delete_unknown_scene_returns_not_found() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;

    let response = app
        .oneshot(
            Request::delete("/api/scenes/42")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");

    assert_eq!(response.status(), StatusCode::NOT_FOUND);
    let bytes = to_bytes(response.into_body(), usize::MAX).await.expect("body");
    let body: Value = serde_json::from_slice(&bytes).expect("json error");
    assert_eq!(body["error"], "Аннотации для сцены не найдены");
}
```

Примечание к последнему assert: `RepositoryError::NotFound` маппится в «Аннотации для сцены не найдены» (существующий маппинг из #42). Спека обещала «Сцена не найдена» — в реализации Task 2 выбрать: переиспользовать существующее сообщение (не плодим варианты) — **решение: оставить существующее сообщение**, assert выше написан под него; в спеку-файл правку не вносим (план фиксирует факт).

- [ ] **Step 6: проверки и коммит**

Run отдельно: `cargo fmt --all`; `cargo fmt --all --check`; `cargo clippy --workspace --all-targets -- -D warnings`; `cargo test --workspace`.
Expected: 4 новых integration-теста зелёные + прежние.

```bash
git add packages/api/src/api packages/api/Cargo.toml packages/api/tests/scenes_api.rs
git commit -m "#43 Add GET/DELETE /api/scenes endpoints with integration tests"
```

---

### Task 3 (frontend): типы, API-клиент, сторы app-view и scene-library

**Files:**
- Create: `packages/web/src/features/scene-library/model/scene-summary.ts` (тип)
- Create: `packages/web/src/features/scene-library/api/scenes-api.ts`
- Create: `packages/web/src/features/scene-library/model/scene-library-store.ts`
- Create: `packages/web/src/features/scene-library/index.ts` (barrel)
- Create: `packages/web/src/shared/model/app-view-store.ts`
- Test: `packages/web/src/features/scene-library/model/scene-library-store.test.ts`, `packages/web/src/shared/model/app-view-store.test.ts`

**Interfaces:**
- Produces: `SceneSummary` (camelCase, как JSON API); `useAppViewStore { view: 'library' | 'editor', openLibrary(), openEditor() }`; `useSceneLibraryStore { scenes, status, refresh() }`; `fetchScenes()`, `deleteSceneRequest(id)` — используются в Tasks 4–6.

- [ ] **Step 1: `packages/web/src/shared/model/app-view-store.ts`**

```ts
import { create } from 'zustand'

export type AppView = 'library' | 'editor'

interface AppViewState {
  view: AppView
  openLibrary: () => void
  openEditor: () => void
}

export const useAppViewStore = create<AppViewState>((set) => ({
  view: 'editor',
  openLibrary: () => {
    set({ view: 'library' })
  },
  openEditor: () => {
    set({ view: 'editor' })
  },
}))
```

Тест `app-view-store.test.ts`: переключение editor → library → editor.

- [ ] **Step 2: `packages/web/src/features/scene-library/model/scene-summary.ts`**

```ts
/** Строка реестра сцен — зеркало `SceneSummary` backend (camelCase, как в JSON). */
export interface SceneSummary {
  id: number
  sceneKey: string
  fileName: string
  format: string
  /** Шов под server-side источники; сейчас всегда 'local-file'. */
  source: string
  objectCount: number
  updatedAt: string
}
```

- [ ] **Step 3: `packages/web/src/features/scene-library/api/scenes-api.ts`**

```ts
import type { SceneSummary } from '../model/scene-summary'

function getAnnotationApiBaseUrl(): string {
  const configuredBaseUrl = import.meta.env.VITE_ANNOTATION_API_BASE_URL?.trim()
  if (configuredBaseUrl) {
    return configuredBaseUrl.replace(/\/+$/, '')
  }

  return import.meta.env.MODE === 'development' ? 'http://localhost:8080' : ''
}

function buildApiUrl(path: string): string {
  const baseUrl = getAnnotationApiBaseUrl()
  return baseUrl === '' ? path : `${baseUrl}${path}`
}

export async function fetchScenes(): Promise<SceneSummary[]> {
  const response = await fetch(buildApiUrl('/api/scenes'))

  if (!response.ok) {
    throw new Error('Не удалось загрузить список сцен')
  }

  return (await response.json()) as SceneSummary[]
}

export async function deleteSceneRequest(id: number): Promise<void> {
  const response = await fetch(buildApiUrl(`/api/scenes/${String(id)}`), {
    method: 'DELETE',
  })

  if (!response.ok) {
    throw new Error('Не удалось удалить сцену')
  }
}
```

- [ ] **Step 4: `packages/web/src/features/scene-library/model/scene-library-store.ts`**

```ts
import { create } from 'zustand'

import { fetchScenes } from '../api/scenes-api'
import type { SceneSummary } from './scene-summary'

export type SceneLibraryStatus = 'idle' | 'loading' | 'loaded' | 'error'

interface SceneLibraryState {
  scenes: SceneSummary[]
  status: SceneLibraryStatus
  refresh: () => Promise<void>
}

export const useSceneLibraryStore = create<SceneLibraryState>((set) => ({
  scenes: [],
  status: 'idle',
  refresh: async () => {
    set({ status: 'loading' })
    try {
      const scenes = await fetchScenes()
      set({ scenes, status: 'loaded' })
    } catch {
      set({ scenes: [], status: 'error' })
    }
  },
}))
```

- [ ] **Step 5: `packages/web/src/features/scene-library/index.ts`**

```ts
export { fetchScenes, deleteSceneRequest } from './api/scenes-api'
export type { SceneSummary } from './model/scene-summary'
export { useSceneLibraryStore, type SceneLibraryStatus } from './model/scene-library-store'
```

- [ ] **Step 6: тест `scene-library-store.test.ts`**

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api/scenes-api', () => ({
  fetchScenes: vi.fn(),
}))

import { fetchScenes } from '../api/scenes-api'
import { useSceneLibraryStore } from './scene-library-store'
import type { SceneSummary } from './scene-summary'

const sampleScene: SceneSummary = {
  id: 1,
  sceneKey: 'demo.pcd',
  fileName: 'demo.pcd',
  format: 'pcd',
  source: 'local-file',
  objectCount: 2,
  updatedAt: '2026-10-13T12:00:00+00:00',
}

describe('useSceneLibraryStore', () => {
  beforeEach(() => {
    vi.mocked(fetchScenes).mockReset()
    useSceneLibraryStore.setState({ scenes: [], status: 'idle' })
  })

  it('загружает список сцен', async () => {
    vi.mocked(fetchScenes).mockResolvedValue([sampleScene])

    await useSceneLibraryStore.getState().refresh()

    expect(useSceneLibraryStore.getState().status).toBe('loaded')
    expect(useSceneLibraryStore.getState().scenes).toEqual([sampleScene])
  })

  it('переводит стор в error при сбое API', async () => {
    vi.mocked(fetchScenes).mockRejectedValue(new Error('network'))

    await useSceneLibraryStore.getState().refresh()

    expect(useSceneLibraryStore.getState().status).toBe('error')
    expect(useSceneLibraryStore.getState().scenes).toEqual([])
  })
})
```

- [ ] **Step 7: проверки и коммит**

Run: `corepack pnpm -F web format`; затем `corepack pnpm -F web lint`; `corepack pnpm -F web typecheck`; `corepack pnpm -F web test`.
Expected: зелёные.

```bash
git add packages/web/src/features/scene-library packages/web/src/shared/model
git commit -m "#43 Add scene-library API client, types, app-view and library stores"
```

---

### Task 4 (frontend): ConfirmDialog в shared/ui + danger-вариант Button

**Files:**
- Modify: `packages/web/src/shared/ui/button/button.tsx` (+ variant `danger`)
- Create: `packages/web/src/shared/ui/confirm-dialog/confirm-dialog.tsx`
- Create: `packages/web/src/shared/ui/confirm-dialog/index.ts`
- Test: `packages/web/src/shared/ui/confirm-dialog/confirm-dialog.test.tsx`

**Interfaces:**
- Produces: `ConfirmDialog { title, description?, confirmLabel, onConfirm, onCancel }`; `Button variant="danger"` — используется в Task 5 (delete-scene).

- [ ] **Step 1: danger-вариант в `button.tsx`**

```ts
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
```

и в `VARIANT_CLASSES`:

```ts
  danger: 'border-danger/40 bg-surface text-danger hover:bg-danger/10',
```

- [ ] **Step 2: `packages/web/src/shared/ui/confirm-dialog/confirm-dialog.tsx`**

```tsx
import type { ReactElement } from 'react'

import { Button } from '../button'

export interface ConfirmDialogProps {
  title: string
  description?: string
  confirmLabel: string
  cancelLabel?: string
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel = 'Отмена',
  onConfirm,
  onCancel,
}: ConfirmDialogProps): ReactElement {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-40 flex items-center justify-center bg-base/70 p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm rounded-lg border border-edge bg-surface p-4 shadow-xl"
        onClick={(event) => {
          event.stopPropagation()
        }}
      >
        <h2 className="text-sm font-semibold text-fg">{title}</h2>
        {description !== undefined ? (
          <p className="mt-2 text-xs text-muted">{description}</p>
        ) : null}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant="danger" size="sm" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}
```

`index.ts`: `export { ConfirmDialog, type ConfirmDialogProps } from './confirm-dialog'`.

- [ ] **Step 3: тест `confirm-dialog.test.tsx`**

```tsx
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { ConfirmDialog } from './confirm-dialog'

describe('ConfirmDialog', () => {
  it('вызывает onConfirm по кнопке подтверждения', () => {
    const onConfirm = vi.fn()
    render(
      <ConfirmDialog title="Удалить сцену?" confirmLabel="Удалить" onConfirm={onConfirm} onCancel={vi.fn()} />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Удалить' }))

    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('вызывает onCancel по кнопке отмены', () => {
    const onCancel = vi.fn()
    render(
      <ConfirmDialog title="Удалить сцену?" confirmLabel="Удалить" onConfirm={vi.fn()} onCancel={onCancel} />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }))

    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
```

- [ ] **Step 4: проверки и коммит**

Run: `corepack pnpm -F web format`; `lint`; `typecheck`; `test`.

```bash
git add packages/web/src/shared/ui/button packages/web/src/shared/ui/confirm-dialog
git commit -m "#43 Add ConfirmDialog primitive and danger button variant"
```

---

### Task 5 (frontend): фичи open-scene и delete-scene + виджет scene-library

**Files:**
- Create: `packages/web/src/features/open-scene/model/expected-scene-file-store.ts`
- Create: `packages/web/src/features/open-scene/ui/open-scene-button.tsx`
- Create: `packages/web/src/features/open-scene/index.ts`
- Create: `packages/web/src/features/delete-scene/api/delete-scene.ts`
- Create: `packages/web/src/features/delete-scene/model/delete-scene-store.ts`
- Create: `packages/web/src/features/delete-scene/ui/delete-scene-confirm-dialog.tsx`
- Create: `packages/web/src/features/delete-scene/ui/delete-scene-button.tsx`
- Create: `packages/web/src/features/delete-scene/index.ts`
- Create: `packages/web/src/widgets/scene-library/lib/format-relative-time.ts`
- Create: `packages/web/src/widgets/scene-library/ui/scene-library-page.tsx`
- Create: `packages/web/src/widgets/scene-library/index.ts`
- Modify: `packages/web/src/features/import-point-cloud/model/use-point-cloud-file-import.ts` (+ опция `getExpectedFileName`)
- Test: тесты сторов/компонентов (перечислены в шагах)

**Interfaces:**
- Consumes: Task 3 (stores, API, `SceneSummary`), Task 4 (`ConfirmDialog`).
- Produces: `useExpectedSceneFileStore { expectedFileName, expectFile(), clear() }`; `OpenSceneButton { scene, onPickFile }`; `DeleteSceneButton { scene }`, `DeleteSceneConfirmDialog`, `useDeleteSceneStore`; `SceneLibraryPage { onPickFile }` — композиция в Task 6 (main.tsx). Опция `getExpectedFileName` в `usePointCloudFileImport` — подключается в Task 6.

- [ ] **Step 1: `open-scene/model/expected-scene-file-store.ts`**

```ts
import { create } from 'zustand'

interface ExpectedSceneFileState {
  /** Имя файла, которое обязан выбрать пользователь (открытие сцены из библиотеки). */
  expectedFileName: string | null
  expectFile: (fileName: string) => void
  clear: () => void
}

export const useExpectedSceneFileStore = create<ExpectedSceneFileState>((set) => ({
  expectedFileName: null,
  expectFile: (fileName) => {
    set({ expectedFileName: fileName })
  },
  clear: () => {
    set({ expectedFileName: null })
  },
}))
```

- [ ] **Step 2: `open-scene/ui/open-scene-button.tsx`**

```tsx
import { FolderOpen } from 'lucide-react'
import type { ReactElement } from 'react'

import type { SceneSummary } from '@/features/scene-library'
import { IconButton } from '@/shared/ui/icon-button'

import { useExpectedSceneFileStore } from '../model/expected-scene-file-store'

export interface OpenSceneButtonProps {
  scene: SceneSummary
  onPickFile: () => void
}

export function OpenSceneButton({ scene, onPickFile }: OpenSceneButtonProps): ReactElement {
  const expectFile = useExpectedSceneFileStore((state) => state.expectFile)

  return (
    <IconButton
      label={`Открыть сцену ${scene.fileName}`}
      onClick={() => {
        expectFile(scene.sceneKey)
        onPickFile()
      }}
    >
      <FolderOpen size={16} aria-hidden="true" />
    </IconButton>
  )
}
```

`open-scene/index.ts`:

```ts
export { useExpectedSceneFileStore } from './model/expected-scene-file-store'
export { OpenSceneButton, type OpenSceneButtonProps } from './ui/open-scene-button'
```

- [ ] **Step 3: проверка имени в `use-point-cloud-file-import.ts`**

В `UsePointCloudFileImportOptions` добавить:

```ts
  /** Если задано — выбранный файл обязан называться именно так (открытие сцены из библиотеки). */
  getExpectedFileName?: (() => string | null) | undefined
  /** Вызывается, когда имя выбранного файла не совпало с ожидаемым (импорт не выполняется). */
  onUnexpectedFile?: ((expectedName: string, actualName: string) => void) | undefined
```

В начало `handleFile` (до валидации расширения):

```ts
    const expectedFileName = getExpectedFileName?.() ?? null
    if (expectedFileName !== null && file.name !== expectedFileName) {
      const mismatchMessage = `Выбранный файл ${file.name} не соответствует сцене ${expectedFileName}`
      setStatus('error')
      setMessage(mismatchMessage)
      showErrorMessage(mismatchMessage)
      onUnexpectedFile?.(expectedFileName, file.name)
      return
    }
```

(`onImportError` при несовпадении НЕ вызываем — это не сбой импорта, сцена в редакторе не трогается.)

Тест (расширить существующий `use-point-cloud-file-import.test.tsx`): сценарий — `getExpectedFileName` возвращает `'demo.pcd'`, передан файл `other.pcd` → `onSceneParsed` не вызван, `onUnexpectedFile` вызван с `('demo.pcd', 'other.pcd')`, в toast-сторе сообщение о несоответствии.

- [ ] **Step 4: `delete-scene/api/delete-scene.ts`**

```ts
export { deleteSceneRequest } from '@/features/scene-library'
```

(Переэкспорт, чтобы фича delete-scene не импортировала api-файл соседней фичи напрямую — единая точка входа через barrel `scene-library`. Если lint FSD не возражает против прямого импорта из barrel — ок; прямой импорт внутренних файлов чужой фичи запрещён.)

- [ ] **Step 5: `delete-scene/model/delete-scene-store.ts`**

```ts
import { create } from 'zustand'

import type { SceneSummary } from '@/features/scene-library'
import { useToastStore } from '@/shared/ui/toast'

import { deleteSceneRequest } from '../api/delete-scene'

interface DeleteSceneState {
  pendingScene: SceneSummary | null
  isDeleting: boolean
  requestDelete: (scene: SceneSummary) => void
  cancelDelete: () => void
  confirmDelete: () => Promise<void>
}

export const useDeleteSceneStore = create<DeleteSceneState>((set, get) => ({
  pendingScene: null,
  isDeleting: false,
  requestDelete: (scene) => {
    set({ pendingScene: scene })
  },
  cancelDelete: () => {
    set({ pendingScene: null })
  },
  confirmDelete: async () => {
    const scene = get().pendingScene
    if (scene === null) {
      return
    }

    set({ isDeleting: true })
    try {
      await deleteSceneRequest(scene.id)
      useToastStore.getState().showToast('success', `Сцена ${scene.fileName} удалена`)
      set({ pendingScene: null })
    } catch {
      useToastStore.getState().showToast('error', 'Не удалось удалить сцену')
    } finally {
      set({ isDeleting: false })
    }
  },
}))
```

- [ ] **Step 6: UI delete-scene**

`ui/delete-scene-button.tsx`:

```tsx
import { Trash2 } from 'lucide-react'
import type { ReactElement } from 'react'

import type { SceneSummary } from '@/features/scene-library'
import { IconButton } from '@/shared/ui/icon-button'

import { useDeleteSceneStore } from '../model/delete-scene-store'

export function DeleteSceneButton({ scene }: { scene: SceneSummary }): ReactElement {
  const requestDelete = useDeleteSceneStore((state) => state.requestDelete)

  return (
    <IconButton label={`Удалить сцену ${scene.fileName}`} onClick={() => {
      requestDelete(scene)
    }}>
      <Trash2 size={16} aria-hidden="true" />
    </IconButton>
  )
}
```

`ui/delete-scene-confirm-dialog.tsx`:

```tsx
import type { ReactElement } from 'react'

import { ConfirmDialog } from '@/shared/ui/confirm-dialog'

import { useDeleteSceneStore } from '../model/delete-scene-store'

export function DeleteSceneConfirmDialog({
  onDeleted,
}: {
  onDeleted: () => void
}): ReactElement | null {
  const pendingScene = useDeleteSceneStore((state) => state.pendingScene)
  const cancelDelete = useDeleteSceneStore((state) => state.cancelDelete)
  const confirmDelete = useDeleteSceneStore((state) => state.confirmDelete)

  if (pendingScene === null) {
    return null
  }

  return (
    <ConfirmDialog
      title={`Удалить сцену ${pendingScene.fileName}?`}
      description="Будут удалены сцена и её аннотации. Это действие нельзя отменить."
      confirmLabel="Удалить"
      onConfirm={() => {
        void confirmDelete().then(onDeleted)
      }}
      onCancel={cancelDelete}
    />
  )
}
```

`delete-scene/index.ts`:

```ts
export { useDeleteSceneStore } from './model/delete-scene-store'
export { DeleteSceneButton } from './ui/delete-scene-button'
export { DeleteSceneConfirmDialog } from './ui/delete-scene-confirm-dialog'
```

- [ ] **Step 7: виджет `scene-library`**

`lib/format-relative-time.ts`:

```ts
/** Относительное время на русском: «только что», «N мин назад», «N ч назад», «N дн назад» или дата. */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const timestamp = Date.parse(iso)
  if (Number.isNaN(timestamp)) {
    return iso
  }

  const diffSeconds = Math.max(0, Math.round((now.getTime() - timestamp) / 1000))
  if (diffSeconds < 60) {
    return 'только что'
  }
  const diffMinutes = Math.floor(diffSeconds / 60)
  if (diffMinutes < 60) {
    return `${String(diffMinutes)} мин назад`
  }
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) {
    return `${String(diffHours)} ч назад`
  }
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays < 7) {
    return `${String(diffDays)} дн назад`
  }

  return new Date(timestamp).toLocaleDateString('ru-RU')
}
```

`ui/scene-library-page.tsx`:

```tsx
import { CloudUpload } from 'lucide-react'
import type { ReactElement } from 'react'

import { DeleteSceneButton, DeleteSceneConfirmDialog } from '@/features/delete-scene'
import { OpenSceneButton } from '@/features/open-scene'
import { useSceneLibraryStore } from '@/features/scene-library'
import { Button } from '@/shared/ui/button'
import { EmptyState } from '@/shared/ui/empty-state'

import { formatRelativeTime } from '../lib/format-relative-time'

export interface SceneLibraryPageProps {
  onPickFile: () => void
}

export function SceneLibraryPage({ onPickFile }: SceneLibraryPageProps): ReactElement {
  const scenes = useSceneLibraryStore((state) => state.scenes)
  const status = useSceneLibraryStore((state) => state.status)
  const refresh = useSceneLibraryStore((state) => state.refresh)

  return (
    <section className="flex min-h-0 flex-1 flex-col bg-base" aria-label="Библиотека сцен">
      <div className="flex items-center justify-between border-b border-edge px-4 py-2">
        <h2 className="text-sm font-semibold text-fg">Библиотека сцен</h2>
        <Button variant="primary" size="sm" onClick={onPickFile}>
          <CloudUpload size={14} aria-hidden="true" />
          Выбрать файл
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {status === 'error' ? (
          <EmptyState
            icon={<CloudUpload size={32} aria-hidden="true" />}
            title="Не удалось загрузить список сцен"
            description="Проверьте доступность backend и попробуйте снова."
          >
            <Button variant="secondary" size="sm" onClick={() => void refresh()}>
              Повторить
            </Button>
          </EmptyState>
        ) : null}

        {status !== 'error' && scenes.length === 0 ? (
          <EmptyState
            icon={<CloudUpload size={32} aria-hidden="true" />}
            title="Нет размеченных сцен"
            description="Выберите файл облака точек, чтобы начать разметку."
          >
            <Button variant="primary" size="sm" onClick={onPickFile}>
              Выбрать файл
            </Button>
          </EmptyState>
        ) : null}

        {scenes.length > 0 ? (
          <ul className="divide-y divide-edge">
            {scenes.map((scene) => (
              <li key={scene.id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-raised">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm text-fg">{scene.fileName}</div>
                  <div className="text-xs text-muted">
                    {scene.format.toUpperCase()} · объектов: {scene.objectCount} ·{' '}
                    {formatRelativeTime(scene.updatedAt)}
                  </div>
                </div>
                <OpenSceneButton scene={scene} onPickFile={onPickFile} />
                <DeleteSceneButton scene={scene} />
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <DeleteSceneConfirmDialog
        onDeleted={() => {
          void refresh()
        }}
      />
    </section>
  )
}
```

`widgets/scene-library/index.ts`:

```ts
export { SceneLibraryPage, type SceneLibraryPageProps } from './ui/scene-library-page'
```

- [ ] **Step 8: тесты**

- `format-relative-time.test.ts`: «только что» (<60с), «5 мин назад», «3 ч назад», «2 дн назад», старая дата → `toLocaleDateString('ru-RU')`, невалидная строка → как есть.
- `delete-scene-store.test.ts` (мок `../api/delete-scene`): `requestDelete` ставит pendingScene; `cancelDelete` сбрасывает; `confirmDelete` успех → DELETE вызван, toast success, pendingScene null; ошибка → toast error.
- `scene-library-page.test.tsx` (мок `@/features/scene-library` store через `useSceneLibraryStore.setState` и мок `fetchScenes`): рендер строк сцены; пустое состояние; error-состояние с кнопкой «Повторить».
- open-scene: тест кнопки — клик ставит `expectedFileName` и вызывает `onPickFile`.

- [ ] **Step 9: проверки и коммит**

Run: `corepack pnpm -F web format`; `lint`; `typecheck`; `test`.

```bash
git add packages/web/src/features/open-scene packages/web/src/features/delete-scene packages/web/src/widgets/scene-library packages/web/src/features/import-point-cloud
git commit -m "#43 Add open-scene and delete-scene features with scene library page"
```

---

### Task 6 (frontend): переключение экранов в main.tsx + кнопка в AppHeader + стартовый экран

**Files:**
- Modify: `packages/web/src/widgets/app-shell/ui/app-header.tsx` (+ кнопка переключения экрана)
- Modify: `packages/web/src/main.tsx` (view-switching, стартовый refresh, проводка `getExpectedFileName`)
- Test: обновить существующие тесты main/viewer при необходимости (e2e якоря не меняются)

**Interfaces:**
- Consumes: всё из Tasks 3–5.

- [ ] **Step 1: `app-header.tsx` — кнопка «Библиотека»/«Редактор»**

В props добавить:

```ts
export interface AppHeaderProps {
  isSidebarVisible: boolean
  onToggleSidebar: () => void
  view: 'library' | 'editor'
  onToggleView: () => void
}
```

Кнопка — первой в правой группе (до `ExportAnnotationButton`):

```tsx
        <IconButton
          label={view === 'editor' ? 'Библиотека сцен' : 'К редактору'}
          onClick={onToggleView}
        >
          {view === 'editor' ? (
            <Library size={16} aria-hidden="true" />
          ) : (
            <PencilRuler size={16} aria-hidden="true" />
          )}
        </IconButton>
        <ToolbarDivider />
```

Импорты иконок: `Library, PencilRuler` из `lucide-react`.

- [ ] **Step 2: `main.tsx` — view-switching**

В `App()` добавить:

```tsx
  const view = useAppViewStore((state) => state.view)
  const openLibrary = useAppViewStore((state) => state.openLibrary)
  const openEditor = useAppViewStore((state) => state.openEditor)
```

Стартовый экран (один раз на маунт):

```tsx
  useEffect(() => {
    void useSceneLibraryStore
      .getState()
      .refresh()
      .then(() => {
        if (useSceneLibraryStore.getState().scenes.length > 0) {
          useAppViewStore.getState().openLibrary()
        }
      })
  }, [])
```

В `usePointCloudFileImport` добавить опции:

```tsx
    getExpectedFileName: () => useExpectedSceneFileStore.getState().expectedFileName,
    onUnexpectedFile: () => {
      useExpectedSceneFileStore.getState().clear()
    },
```

В `handleSceneParsed` — переход в редактор после любого успешного импорта:

```tsx
  function handleSceneParsed(scene: PointCloudScene, fileName: string): void {
    useExpectedSceneFileStore.getState().clear()
    runWithAnnotationAutosaveSuppressed(() => {
      useAnnotationSaveStatusStore.getState().reset()
      applySuccessfulSceneImport(scene, fileName, sessionActions)
    })
    openEditor()
  }
```

Рендер: обёртка по `view`:

```tsx
  return (
    <main className="flex h-screen flex-col bg-base text-fg">
      <AppHeader
        isSidebarVisible={isSidebarVisible}
        onToggleSidebar={() => {
          setIsSidebarVisible((visible) => !visible)
        }}
        view={view}
        onToggleView={() => {
          if (useAppViewStore.getState().view === 'editor') {
            void useSceneLibraryStore.getState().refresh()
            openLibrary()
          } else {
            openEditor()
          }
        }}
      />
      {view === 'library' ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <SceneLibraryPage onPickFile={openFilePicker} />
          <input
            id="point-cloud-file-input"
            ref={setFileInputNode}
            type="file"
            accept=".pcd,.ply,.las,.laz"
            className="hidden"
            aria-label="Выбрать файл облака точек"
            onChange={(event) => void handleImportInputChange(event)}
          />
        </div>
      ) : (
        /* текущий editor-блок без изменений (viewer, toolbar, overlay, input, сайдбар) */
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
          ...как сейчас...
        </div>
      )}
      <AppStatusBar />
    </main>
  )
```

ВАЖНО: `<input id="point-cloud-file-input">` в обеих ветках нельзя (дублирование id при одновременном рендере невозможно — ветки взаимоисключающие, так что id уникален в каждый момент; e2e якорь сохраняется, т.к. e2e стартует с пустым реестром → editor). Рефакторить в единый input над ветками НЕЛЬЗЯ: `setFileInputNode` привязан к ref-перемонтированию — оставить по input'у в каждой ветке (при переключении view input перемонтируется — допустимо).

`useEffect` импортировать из react.

- [ ] **Step 3: обновить тесты**

- Тесты AppHeader (если есть) — добавить обязательные props `view`, `onToggleView`.
- Новый тест `main`-композиции не требуется (покрыто юнитами сторов/страниц); e2e критический путь должен пройти без правок (пустой реестр → editor, якоря на месте).

- [ ] **Step 4: проверки и коммит**

Run: `corepack pnpm -F web format`; `lint`; `typecheck`; `test`; затем `corepack pnpm -F web test:e2e`.
Expected: зелёные, e2e без изменений.

```bash
git add packages/web/src/main.tsx packages/web/src/widgets/app-shell
git commit -m "#43 Wire library/editor view switching in app shell"
```

---

### Task 7: ADR-010, документация, полные проверки, PR

**Files:**
- Modify: `docs/adr.md` (+ ADR-010)
- Modify: `packages/api/AGENTS.md` (эндпоинты /api/scenes)
- Modify: `packages/web/AGENTS.md` (view-switching, scene-library, open-scene/delete-scene)
- Modify: `AGENTS.md` (M6: #43 сделана; убрать из «Не реализовано»)
- Modify: `README.md` (раздел «Интерфейс»: экран библиотеки)

- [ ] **Step 1: ADR-010 в конец `docs/adr.md`**

```markdown
---

## ADR-010: Реестр сцен — API, экран библиотеки, шов под server-side источники

**Status:** Accepted  
**Date:** 2026-10-13  

### Context

Сцена существует только в браузере (identity — имя файла). Нужны реестр на backend и UI
библиотеки (issue #43). Backend не хранит облака точек — только аннотации; продуктовая цель
— платформа уровня CVAT/Label Studio (разные типы данных, multi-user в M10).

### Decision

- `GET /api/scenes` (id, sceneKey, fileName, format, source, objectCount, updatedAt;
  сортировка updated_at DESC) и `DELETE /api/scenes/{id}` (числовой id; каскад удаления
  документа в транзакции — SQLite не даёт добавить CASCADE к существующему FK).
- Миграция 0002: `object_count` в `annotation_documents`, пишется при save.
- UI: экран библиотеки (не модалка и не панель — вырастет: фильтры, статусы ревью в M10);
  переключение `library | editor` через zustand, без роутера.
- Открытие сцены — повторный выбор файла с диска; строгое сопоставление `file.name ===
  sceneKey`, несовпадение блокируется с сообщением. Аннотации подхватывает существующий
  restore-механизм.
- Шов под будущее: `source: 'local-file'` в `SceneSummary`; фича `open-scene` инкапсулирует
  получение байтов облака — server-side источники (M8+) не изменят библиотеку и API списка.

### Consequences

- ✅ Библиотека — точка роста под M8–M10 без переделки каркаса.
- ✅ REST-контракт аннотаций и e2e критический путь не изменились.
- ⚠️ Открытие сцены требует наличия файла на диске — до server-side хранения облаков.
- ⚠️ Переименование файла на диске разрывает связь — отдельная будущая задача.
```

- [ ] **Step 2: `packages/api/AGENTS.md`** — в секцию API добавить:

```markdown
- `GET /api/scenes` — реестр сцен (SceneSummary[], сортировка updated_at DESC)
- `DELETE /api/scenes/{id}` — удалить сцену и её аннотации (204; 404, если нет)
```

- [ ] **Step 3: `packages/web/AGENTS.md`**

В FSD-дерево добавить `widgets/scene-library`, `features/scene-library`, `features/open-scene`,
`features/delete-scene`, `shared/model/app-view-store.ts`. В «Ключевые модули»:

```markdown
- `widgets/scene-library/` — экран библиотеки сцен (список реестра, открытие/удаление)
- `features/scene-library/` — API `/api/scenes` + стор списка
- `features/open-scene/` — открытие сцены из библиотеки (строгое сопоставление имени файла)
- `features/delete-scene/` — удаление сцены с подтверждением
- `shared/model/app-view-store.ts` — переключение экранов library/editor (роутера нет)
```

- [ ] **Step 4: корневой `AGENTS.md`** — M6: «SQLite (сделано: #42), реестр сцен (сделано: #43), ревизии»; из «Не реализовано» убрать «реестр сцен (#43)».

- [ ] **Step 5: `README.md`** — в раздел «Интерфейс» добавить пункт:

```markdown
- **Библиотека сцен**: при запуске (если реестр непуст) или по кнопке в шапке показывает размеченные сцены; открытие сцены — выбором того же файла с диска, удаление — с подтверждением.
```

- [ ] **Step 6: полные проверки из корня (отдельными командами)**

```bash
corepack pnpm format:check
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test
corepack pnpm -F web test:e2e
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

Плюс ручной smoke: поднять api (`cargo run -p pca-api`) и web (`corepack pnpm dev --port 5199`) в одном bash-вызове, playwright-скриптом: импорт demo-сцены → добавить бокс → дождаться автосейва → открыть библиотеку → сцена в списке → удалить → пустое состояние. Оба сервера убить в том же вызове.

- [ ] **Step 7: коммит, push, PR**

```bash
git add docs/adr.md AGENTS.md packages/api/AGENTS.md packages/web/AGENTS.md README.md docs/superpowers/plans/2026-10-13-scenes-registry.md
git commit -m "#43 Add ADR-010 and refresh docs for scenes registry"
git push -u origin 43-scenes-registry
```

PR: `gh pr create --title "#43 Add scenes registry: API and library UI" --body-file <tmp>` с «Closes #43» и чек-листом проверок. Дождаться CI (`gh pr checks --watch`). Мерж — по команде пользователя.

---

## Self-review плана (проведён автором)

- Покрытие спеки: эндпоинты (Task 2), object_count (Task 1), экран библиотеки (Tasks 3–6),
  открытие/удаление (Task 5), стартовый экран (Task 6), ADR/доки (Task 7). Не-цели не реализуются.
- Отклонение от спеки зафиксировано в Task 2 Step 5: сообщение 404 для DELETE —
  переиспользуем «Аннотации для сцены не найдены» (существующий маппинг NotFound), а не
  «Сцена не найдена» — одно сообщение на весь NotFound.
- Типы согласованы: `SceneSummary` (backend camelCase JSON ↔ TS-интерфейс), сигнатуры
  сторов и пропсов повторяются в Tasks 5–6 без расхождений.
- FSD: виджет импортирует фичи (`widgets/scene-library → features/*`), фичи не импортируют
  друг друга напрямую (delete-scene идёт через barrel scene-library; open-scene связан с
  import-point-cloud только через опции-колбэки, подключаемые в main.tsx).
- e2e-якорь `#point-cloud-file-input` присутствует в обеих ветках view, ветки взаимоисключающие.
