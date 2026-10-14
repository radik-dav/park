# Revision History (#45) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Каждое сохранение аннотаций оставляет ревизию; история читается через `GET /api/annotations/{scene_id}/revisions[/{n}]`; глубина настраивается env `ANNOTATION_REVISION_LIMIT` (дефолт 50, 0 = безлимит).

**Architecture:** таблица `annotation_revisions` (полная копия документа, PK `(scene_id, revision)`); запись и очистка — в транзакции `save()`; бэкфилл legacy-документов — идемпотентный шаг в `connect()`; лимит проброшен `main.rs → build_app → SqliteAnnotationRepository`. UI не входит; откат — restore-as-new-revision через обычный POST.

**Tech Stack:** Rust 2024, axum 0.8, sqlx 0.8 (SQLite), serde_json.

**Spec:** `docs/superpowers/specs/2026-10-14-revision-history-design.md`

## Global Constraints

- Rust: clippy без warnings, `cargo fmt` обязателен; `unwrap()`/`expect()` запрещены workspace-lints в прод-коде (в тестах — `#![allow(clippy::unwrap_used, clippy::expect_used)]`).
- Пользовательские сообщения об ошибках — на русском.
- Проверки отдельными командами: `cargo fmt --all` → `cargo fmt --all --check` → `cargo clippy --workspace --all-targets -- -D warnings` → `cargo test --workspace`.
- Коммит-месседжи: `#45 <что сделано>` (en). Ветка: `45-revision-history` (создана).
- Тестовые документы обязаны быть схемно-валидными (#44): объект = `id` + `class` + `shape.cuboid`.

---

### Task 1 (backend): таблица ревизий, хранилище, лимит, бэкфилл

**Files:**
- Create: `packages/api/migrations/0003_annotation_revisions.sql`
- Modify: `packages/api/src/domain/scene.rs` (+ `RevisionSummary`)
- Modify: `packages/api/src/application/repository.rs` (+ методы трейта, + `RevisionNotFound`)
- Modify: `packages/api/src/infrastructure/sqlite.rs` (лимит, save/list/load/delete, бэкфилл, unit-тесты)
- Modify: `packages/api/src/lib.rs` (`DEFAULT_REVISION_LIMIT`, сигнатура `build_app`)
- Modify: `packages/api/src/bin/import-storage.rs` (аргумент connect)
- Modify: `packages/api/tests/annotations_api.rs` (test_app + stub-методы FailingRepository)
- Modify: `packages/api/tests/scenes_api.rs` (test_app)

**Interfaces:**
- Produces: `RevisionSummary { revision: i64, object_count: i64, updated_at: String }` (serde camelCase); трейт `AnnotationRepository` += `list_revisions(&self, scene_key: &str) -> Result<Vec<RevisionSummary>, RepositoryError>` и `load_revision(&self, scene_key: &str, revision: i64) -> Result<Value, RepositoryError>`; `RepositoryError::RevisionNotFound`; `pca_api::DEFAULT_REVISION_LIMIT: u32 = 50`; `build_app(database_url: &str, revision_limit: u32)`; `SqliteAnnotationRepository::connect(database_url: &str, revision_limit: u32)`.

- [x] **Step 1: `packages/api/migrations/0003_annotation_revisions.sql`**

```sql
-- История ревизий аннотаций: полная копия документа на каждое сохранение (issue #45).
CREATE TABLE annotation_revisions (
    scene_id     INTEGER NOT NULL REFERENCES scenes (id),
    revision     INTEGER NOT NULL,
    document     TEXT NOT NULL,
    object_count INTEGER NOT NULL,
    created_at   TEXT NOT NULL,
    PRIMARY KEY (scene_id, revision)
);
```

(Бэкфилл — НЕ в миграции, а идемпотентным шагом в `connect()`, см. Step 4: так его можно покрыть unit-тестом; отклонение от спеки зафиксировано в self-review плана и PR.)

- [x] **Step 2: `domain/scene.rs` — `RevisionSummary` после `SceneSummary`**

```rust
/// Метаданные ревизии для `GET /api/annotations/{scene_id}/revisions`.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RevisionSummary {
    pub revision: i64,
    pub object_count: i64,
    pub updated_at: String,
}
```

Импорт в `infrastructure/sqlite.rs` дополнить: `use crate::domain::scene::{RevisionSummary, SCENE_SOURCE_LOCAL_FILE, SceneSummary, extract_scene_meta};`

- [x] **Step 3: `application/repository.rs`**

В enum после `NotFound`:

```rust
    #[error("Ревизия не найдена")]
    RevisionNotFound,
```

В трейт после `delete_scene`:

```rust
    /// История ревизий сцены (сортировка: revision DESC); NotFound, если сцены нет.
    async fn list_revisions(&self, scene_key: &str) -> Result<Vec<RevisionSummary>, RepositoryError>;
    /// Документ конкретной ревизии; NotFound — сцены нет, RevisionNotFound — ревизии нет.
    async fn load_revision(&self, scene_key: &str, revision: i64) -> Result<Value, RepositoryError>;
```

Импорт: `use crate::domain::scene::{RevisionSummary, SceneSummary};`

- [x] **Step 4: `infrastructure/sqlite.rs` — лимит, бэкфилл, save, новые методы**

Структура и connect:

```rust
/// SQLite-реализация `AnnotationRepository` (sqlx, runtime-запросы).
#[derive(Clone, Debug)]
pub struct SqliteAnnotationRepository {
    pool: SqlitePool,
    /// Лимит глубины истории (0 = безлимит).
    revision_limit: u32,
}

impl SqliteAnnotationRepository {
    /// Подключается к БД по URL (`sqlite:./storage/pca.db`), применяет миграции и бэкфилл ревизий.
    pub async fn connect(database_url: &str, revision_limit: u32) -> Result<Self, RepositoryError> {
        Ok(Self {
            pool: connect(database_url).await?,
            revision_limit,
        })
    }
}
```

В свободную функцию `connect` после `sqlx::migrate!` — вызов бэкфилла:

```rust
    sqlx::migrate!("./migrations").run(&pool).await?;
    backfill_missing_revisions(&pool).await?;

    Ok(pool)
```

Новая функция (рядом с `connect`):

```rust
/// Бэкфилл истории для БД времён до 0003: каждый документ без ревизий получает
/// одну — текущее содержимое с текущим номером. Идемпотентно, вызывается при каждом connect.
async fn backfill_missing_revisions(pool: &SqlitePool) -> Result<(), RepositoryError> {
    sqlx::query(
        "INSERT INTO annotation_revisions (scene_id, revision, document, object_count, created_at)
         SELECT d.scene_id, d.revision, d.document, d.object_count, d.updated_at
         FROM annotation_documents d
         WHERE NOT EXISTS (
             SELECT 1 FROM annotation_revisions r WHERE r.scene_id = d.scene_id
         )",
    )
    .execute(pool)
    .await?;
    Ok(())
}
```

В `save()` — после существующего upsert `annotation_documents`, до `tx.commit()`:

```rust
        let revision: i64 =
            sqlx::query_scalar("SELECT revision FROM annotation_documents WHERE scene_id = ?1")
                .bind(scene_id)
                .fetch_one(&mut *tx)
                .await?;

        sqlx::query(
            "INSERT INTO annotation_revisions (scene_id, revision, document, object_count, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
        )
        .bind(scene_id)
        .bind(revision)
        .bind(&document_json)
        .bind(object_count)
        .bind(&now)
        .execute(&mut *tx)
        .await?;

        if self.revision_limit > 0 {
            // threshold <= 0 — чистить нечего, условие не сработает.
            let threshold = revision - i64::from(self.revision_limit);
            sqlx::query("DELETE FROM annotation_revisions WHERE scene_id = ?1 AND revision <= ?2")
                .bind(scene_id)
                .bind(threshold)
                .execute(&mut *tx)
                .await?;
        }
```

Новые методы трейта (после `delete_scene` в impl-блоке):

```rust
    async fn list_revisions(&self, scene_key: &str) -> Result<Vec<RevisionSummary>, RepositoryError> {
        let scene: Option<(i64,)> = sqlx::query_as("SELECT id FROM scenes WHERE scene_key = ?1")
            .bind(scene_key)
            .fetch_optional(&self.pool)
            .await?;
        scene.ok_or(RepositoryError::NotFound)?;

        let rows: Vec<(i64, i64, String)> = sqlx::query_as(
            "SELECT r.revision, r.object_count, r.created_at
             FROM annotation_revisions r
             JOIN scenes s ON s.id = r.scene_id
             WHERE s.scene_key = ?1
             ORDER BY r.revision DESC",
        )
        .bind(scene_key)
        .fetch_all(&self.pool)
        .await?;

        Ok(rows
            .into_iter()
            .map(|(revision, object_count, updated_at)| RevisionSummary {
                revision,
                object_count,
                updated_at,
            })
            .collect())
    }

    async fn load_revision(&self, scene_key: &str, revision: i64) -> Result<Value, RepositoryError> {
        let scene: Option<(i64,)> = sqlx::query_as("SELECT id FROM scenes WHERE scene_key = ?1")
            .bind(scene_key)
            .fetch_optional(&self.pool)
            .await?;
        scene.ok_or(RepositoryError::NotFound)?;

        let row: Option<(String,)> = sqlx::query_as(
            "SELECT r.document
             FROM annotation_revisions r
             JOIN scenes s ON s.id = r.scene_id
             WHERE s.scene_key = ?1 AND r.revision = ?2",
        )
        .bind(scene_key)
        .bind(revision)
        .fetch_optional(&self.pool)
        .await?;

        let (document_json,) = row.ok_or(RepositoryError::RevisionNotFound)?;
        serde_json::from_str(&document_json).map_err(RepositoryError::Deserialize)
    }
```

В `delete_scene` — первым запросом транзакции (до удаления документа):

```rust
        sqlx::query("DELETE FROM annotation_revisions WHERE scene_id = ?1")
            .bind(id)
            .execute(&mut *tx)
            .await?;
```

- [x] **Step 5: `lib.rs` — константа и сигнатура**

```rust
/// Лимит глубины истории ревизий по умолчанию (env ANNOTATION_REVISION_LIMIT, 0 = безлимит).
pub const DEFAULT_REVISION_LIMIT: u32 = 50;

/// Собирает приложение: подключается к SQLite по `database_url`, применяет миграции.
pub async fn build_app(database_url: &str, revision_limit: u32) -> Result<Router, RepositoryError> {
    let repo = SqliteAnnotationRepository::connect(database_url, revision_limit).await?;
```

- [x] **Step 6: починка call-site'ов**

- `bin/import-storage.rs`: `SqliteAnnotationRepository::connect(&database_url, pca_api::DEFAULT_REVISION_LIMIT).await`.
- `tests/annotations_api.rs`: `pca_api::build_app(&url, pca_api::DEFAULT_REVISION_LIMIT)` (в `test_app` и в `post_twice_increments_revision`); в `FailingRepository` после `delete_scene` — stub'ы:

```rust
        async fn list_revisions(
            &self,
            _scene_key: &str,
        ) -> Result<
            Vec<pca_api::domain::scene::RevisionSummary>,
            pca_api::application::repository::RepositoryError,
        > {
            unreachable!("в этом тесте вызывается только save")
        }

        async fn load_revision(
            &self,
            _scene_key: &str,
            _revision: i64,
        ) -> Result<Value, pca_api::application::repository::RepositoryError> {
            unreachable!("в этом тесте вызывается только save")
        }
```

- `tests/scenes_api.rs`: `pca_api::build_app(&url, pca_api::DEFAULT_REVISION_LIMIT)` в `test_app`.
- `sqlite.rs` unit-тесты `test_repo`: `SqliteAnnotationRepository::connect(&url, 50)` (в хелпере — параметр limit, см. Step 7).

- [x] **Step 7: unit-тесты в `sqlite.rs`**

Хелпер с лимитом:

```rust
    async fn test_repo_with_limit(dir: &tempfile::TempDir, limit: u32) -> SqliteAnnotationRepository {
        let url = format!("sqlite:{}", dir.path().join("test.db").display());
        SqliteAnnotationRepository::connect(&url, limit)
            .await
            .expect("connect")
    }

    async fn test_repo(dir: &tempfile::TempDir) -> SqliteAnnotationRepository {
        test_repo_with_limit(dir, 50).await
    }
```

Схемно-валидный документ с N объектами — уже есть `sample_document_with_objects` (дополнить объектами по образцу scenes_api: `class` + `shape.cuboid`; текущий вариант с голым `id` оставить — он не проходит HTTP, но `save()` репозитория схему не проверяет; для новых тестов использовать полный объект):

```rust
    fn valid_object(index: usize) -> Value {
        json!({
            "id": format!("cuboid-{index}"),
            "class": { "label": "Объект" },
            "shape": {
                "type": "cuboid",
                "cuboid": {
                    "center": { "x": 0.0, "y": 0.0, "z": 0.0 },
                    "size": { "x": 1.0, "y": 1.0, "z": 1.0 },
                    "rotation": { "type": "euler-xyz-radians", "eulerXyz": { "x": 0.0, "y": 0.0, "z": 0.0 } }
                }
            }
        })
    }

    fn document_with_objects(relative_path: &str, object_count: usize) -> Value {
        json!({
            "formatVersion": "1.0.0",
            "scene": {
                "id": relative_path,
                "name": relative_path,
                "sourcePointCloud": { "relativePath": relative_path, "format": "pcd" },
                "metadata": { "lengthUnit": "m", "upAxis": "z" }
            },
            "objects": (0..object_count).map(valid_object).collect::<Vec<_>>()
        })
    }
```

Тесты:

```rust
    #[tokio::test]
    async fn save_keeps_every_revision_with_exact_document() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;
        let v1 = document_with_objects("scene-a.pcd", 0);
        let v2 = document_with_objects("scene-a.pcd", 1);
        let v3 = document_with_objects("scene-a.pcd", 2);

        repo.save(&v1).await.expect("save 1");
        repo.save(&v2).await.expect("save 2");
        repo.save(&v3).await.expect("save 3");

        let revisions = repo.list_revisions("scene-a.pcd").await.expect("list");
        assert_eq!(revisions.len(), 3);
        assert_eq!(revisions[0].revision, 3, "сортировка DESC: новейшая первая");
        assert_eq!(revisions[0].object_count, 2);
        assert_eq!(revisions[2].revision, 1);

        assert_eq!(repo.load_revision("scene-a.pcd", 1).await.expect("rev 1"), v1);
        assert_eq!(repo.load_revision("scene-a.pcd", 2).await.expect("rev 2"), v2);
        // Текущий документ — последняя ревизия.
        assert_eq!(repo.load("scene-a.pcd").await.expect("load"), v3);
    }

    #[tokio::test]
    async fn revisions_are_pruned_to_limit() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo_with_limit(&dir, 2).await;

        for count in 0..3 {
            repo.save(&document_with_objects("scene-a.pcd", count))
                .await
                .expect("save");
        }

        let revisions = repo.list_revisions("scene-a.pcd").await.expect("list");
        assert_eq!(
            revisions.iter().map(|r| r.revision).collect::<Vec<_>>(),
            vec![3, 2],
            "при limit=2 остаются две новейшие ревизии"
        );
        let error = repo.load_revision("scene-a.pcd", 1).await.expect_err("pruned");
        assert!(matches!(error, RepositoryError::RevisionNotFound));
    }

    #[tokio::test]
    async fn zero_limit_disables_pruning() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo_with_limit(&dir, 0).await;

        for count in 0..3 {
            repo.save(&document_with_objects("scene-a.pcd", count))
                .await
                .expect("save");
        }

        let revisions = repo.list_revisions("scene-a.pcd").await.expect("list");
        assert_eq!(revisions.len(), 3, "limit=0 — безлимитная история");
    }

    #[tokio::test]
    async fn revisions_of_unknown_scene_return_not_found() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        let list_error = repo.list_revisions("missing.pcd").await.expect_err("must fail");
        assert!(matches!(list_error, RepositoryError::NotFound));
        let load_error = repo
            .load_revision("missing.pcd", 1)
            .await
            .expect_err("must fail");
        assert!(matches!(load_error, RepositoryError::NotFound));
    }

    #[tokio::test]
    async fn delete_scene_removes_revisions() {
        let dir = tempfile::tempdir().expect("tempdir");
        let repo = test_repo(&dir).await;

        repo.save(&document_with_objects("gone.pcd", 0)).await.expect("save 1");
        repo.save(&document_with_objects("gone.pcd", 1)).await.expect("save 2");
        let scenes = repo.list_scenes().await.expect("list scenes");

        repo.delete_scene(scenes[0].id).await.expect("delete");

        let error = repo.list_revisions("gone.pcd").await.expect_err("must fail");
        assert!(matches!(error, RepositoryError::NotFound));
    }

    #[tokio::test]
    async fn connect_backfills_revisions_for_pre_0003_documents() {
        let dir = tempfile::tempdir().expect("tempdir");
        let url = format!("sqlite:{}", dir.path().join("test.db").display());

        // Имитируем БД времён до 0003: сцена + документ revision=3 без строк в annotation_revisions.
        let pool = connect(&url).await.expect("connect (пустая БД)");
        sqlx::query(
            "INSERT INTO scenes (id, scene_key, file_name, format, created_at, updated_at)
             VALUES (1, 'legacy.pcd', 'legacy.pcd', 'pcd', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
        )
        .execute(&pool)
        .await
        .expect("insert scene");
        sqlx::query(
            "INSERT INTO annotation_documents (scene_id, document, revision, object_count, updated_at)
             VALUES (1, '{\"formatVersion\":\"1.0.0\"}', 3, 0, '2026-01-01T00:00:00Z')",
        )
        .execute(&pool)
        .await
        .expect("insert document");
        drop(pool);

        // Повторный connect — бэкфилл создаёт ревизию 3.
        let repo = SqliteAnnotationRepository::connect(&url, 50).await.expect("reconnect");
        let revisions = repo.list_revisions("legacy.pcd").await.expect("list");
        assert_eq!(revisions.len(), 1);
        assert_eq!(revisions[0].revision, 3);

        // Бэкфилл идемпотентен: ещё один connect не создаёт дублей.
        let repo = SqliteAnnotationRepository::connect(&url, 50).await.expect("reconnect 2");
        assert_eq!(repo.list_revisions("legacy.pcd").await.expect("list").len(), 1);
    }
```

- [x] **Step 8: проверки (отдельными командами)**

Run: `cargo fmt --all`
Run: `cargo fmt --all --check`
Run: `cargo clippy --workspace --all-targets -- -D warnings`
Run: `cargo test --workspace`
Expected: все зелёные (api unit 13+8+6 новых, integration без изменений поведения).

- [x] **Step 9: коммит**

```bash
git add packages/api/migrations/0003_annotation_revisions.sql packages/api/src/domain/scene.rs packages/api/src/application/repository.rs packages/api/src/infrastructure/sqlite.rs packages/api/src/lib.rs packages/api/src/bin/import-storage.rs packages/api/tests/annotations_api.rs packages/api/tests/scenes_api.rs
git commit -m "#45 Store annotation revisions with configurable depth limit"
```

---

### Task 2 (backend): API — эндпоинты ревизий + env-лимит

**Files:**
- Modify: `packages/api/src/api/errors.rs` (маппинг `RevisionNotFound`)
- Create: `packages/api/src/api/handlers/revisions.rs`
- Modify: `packages/api/src/api/handlers/mod.rs`
- Modify: `packages/api/src/api/mod.rs` (маршруты)
- Modify: `packages/api/src/main.rs` (env `ANNOTATION_REVISION_LIMIT`)
- Create: `packages/api/tests/revisions_api.rs`
- Modify: `packages/api/Cargo.toml` (`[[test]] revisions_api`)

**Interfaces:**
- Consumes: Task 1 (`list_revisions`, `load_revision`, `RevisionSummary`, `RevisionNotFound`, `build_app(url, limit)`).
- Produces: `GET /api/annotations/{scene_id}/revisions` → `Json<Vec<RevisionSummary>>`; `GET /api/annotations/{scene_id}/revisions/{n}` → `Json<Value>`.

- [x] **Step 1: `errors.rs`** — в `From<RepositoryError>` после `NotFound`:

```rust
            RepositoryError::RevisionNotFound => {
                Self::NotFound("Ревизия не найдена".to_string())
            }
```

- [x] **Step 2: `api/handlers/revisions.rs`**

```rust
use axum::{
    Json,
    extract::{Path, State},
};
use serde_json::Value;

use crate::domain::scene::RevisionSummary;
use crate::{AppState, api::errors::ApiError};

pub async fn list_revisions(
    State(state): State<AppState>,
    Path(scene_id): Path<String>,
) -> Result<Json<Vec<RevisionSummary>>, ApiError> {
    let revisions = state.repo.list_revisions(&scene_id).await?;

    Ok(Json(revisions))
}

pub async fn get_revision(
    State(state): State<AppState>,
    Path((scene_id, revision)): Path<(String, i64)>,
) -> Result<Json<Value>, ApiError> {
    let document = state.repo.load_revision(&scene_id, revision).await?;

    Ok(Json(document))
}
```

`handlers/mod.rs`: добавить `pub mod revisions;` (после `pub mod annotations;`, до `pub mod scenes;`).

- [x] **Step 3: `api/mod.rs` — маршруты** (после `/api/annotations/{scene_id}`):

```rust
        .route(
            "/api/annotations/{scene_id}/revisions",
            get(handlers::revisions::list_revisions),
        )
        .route(
            "/api/annotations/{scene_id}/revisions/{n}",
            get(handlers::revisions::get_revision),
        )
```

- [x] **Step 4: `main.rs` — env-лимит** (после чтения `port`):

```rust
    let revision_limit = env::var("ANNOTATION_REVISION_LIMIT")
        .ok()
        .map(|value| {
            value.parse::<u32>().unwrap_or_else(|_| {
                eprintln!("ANNOTATION_REVISION_LIMIT должен быть неотрицательным целым (0 = безлимит): {value}");
                std::process::exit(1);
            })
        })
        .unwrap_or(pca_api::DEFAULT_REVISION_LIMIT);

    let app = build_app(&database_url, revision_limit).await?;
```

(строку `let app = build_app(&database_url).await?;` заменить.)

- [x] **Step 5: `packages/api/tests/revisions_api.rs`**

```rust
// Интеграционные тесты истории ревизий: unwrap/expect допустимы.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use serde_json::{Value, json};
use tempfile::tempdir;
use tower::ServiceExt;

async fn test_app_with_limit(dir: &tempfile::TempDir, limit: u32) -> axum::Router {
    let url = format!("sqlite:{}", dir.path().join("test.db").display());
    pca_api::build_app(&url, limit).await.expect("build app")
}

async fn test_app(dir: &tempfile::TempDir) -> axum::Router {
    test_app_with_limit(dir, pca_api::DEFAULT_REVISION_LIMIT).await
}

fn document_with_objects(object_count: usize) -> Value {
    json!({
        "formatVersion": "1.0.0",
        "scene": {
            "id": "scene-a.pcd",
            "name": "scene-a.pcd",
            "sourcePointCloud": { "relativePath": "scene-a.pcd", "format": "pcd" },
            "metadata": { "lengthUnit": "m", "upAxis": "z" }
        },
        "objects": (0..object_count).map(|index| json!({
            "id": format!("cuboid-{index}"),
            "class": { "label": "Объект" },
            "shape": {
                "type": "cuboid",
                "cuboid": {
                    "center": { "x": 0.0, "y": 0.0, "z": 0.0 },
                    "size": { "x": 1.0, "y": 1.0, "z": 1.0 },
                    "rotation": { "type": "euler-xyz-radians", "eulerXyz": { "x": 0.0, "y": 0.0, "z": 0.0 } }
                }
            }
        })).collect::<Vec<_>>()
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
    assert_eq!(response.status(), StatusCode::OK, "POST должен сохранить документ");
}

async fn get_json(app: &axum::Router, uri: &str) -> (StatusCode, Value) {
    let response = app
        .clone()
        .oneshot(Request::get(uri).body(Body::empty()).expect("request"))
        .await
        .expect("response");
    let status = response.status();
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .expect("body bytes");
    let body: Value = serde_json::from_slice(&bytes).expect("JSON body");
    (status, body)
}

#[tokio::test]
async fn revisions_are_listed_newest_first_and_fetched_by_number() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;

    let v1 = document_with_objects(0);
    post_document(&app, &v1).await;
    post_document(&app, &document_with_objects(1)).await;
    post_document(&app, &document_with_objects(2)).await;

    let (status, list) = get_json(&app, "/api/annotations/scene-a.pcd/revisions").await;
    assert_eq!(status, StatusCode::OK);
    let revisions = list.as_array().expect("revisions array");
    assert_eq!(revisions.len(), 3);
    assert_eq!(revisions[0]["revision"], 3, "DESC: новейшая первая");
    assert_eq!(revisions[0]["objectCount"], 2);
    assert_eq!(revisions[2]["revision"], 1);
    assert_eq!(revisions[2]["objectCount"], 0);
    assert!(
        revisions[0]["updatedAt"].as_str().is_some_and(|s| !s.is_empty()),
        "updatedAt заполнен"
    );

    let (status, revision_doc) =
        get_json(&app, "/api/annotations/scene-a.pcd/revisions/1").await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(revision_doc, v1, "ревизия 1 — исходный документ");
}

#[tokio::test]
async fn unknown_scene_and_unknown_revision_return_404() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;

    post_document(&app, &document_with_objects(0)).await;

    let (status, body) = get_json(&app, "/api/annotations/missing.pcd/revisions").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["error"], "Аннотации для сцены не найдены");

    let (status, body) = get_json(&app, "/api/annotations/missing.pcd/revisions/1").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["error"], "Аннотации для сцены не найдены");

    let (status, body) = get_json(&app, "/api/annotations/scene-a.pcd/revisions/99").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["error"], "Ревизия не найдена");
}

#[tokio::test]
async fn revisions_are_pruned_to_configured_limit() {
    let dir = tempdir().expect("tempdir");
    let app = test_app_with_limit(&dir, 2).await;

    post_document(&app, &document_with_objects(0)).await;
    post_document(&app, &document_with_objects(1)).await;
    post_document(&app, &document_with_objects(2)).await;

    let (status, list) = get_json(&app, "/api/annotations/scene-a.pcd/revisions").await;
    assert_eq!(status, StatusCode::OK);
    let revisions = list.as_array().expect("revisions array");
    assert_eq!(revisions.len(), 2, "limit=2 оставляет две новейшие ревизии");
    assert_eq!(revisions[0]["revision"], 3);
    assert_eq!(revisions[1]["revision"], 2);

    let (status, body) = get_json(&app, "/api/annotations/scene-a.pcd/revisions/1").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["error"], "Ревизия не найдена");
}
```

В `Cargo.toml` после `[[test]] scenes_api`:

```toml
[[test]]
name = "revisions_api"
path = "tests/revisions_api.rs"
```

- [x] **Step 6: проверки (отдельными командами)**

Run: `cargo fmt --all`
Run: `cargo fmt --all --check`
Run: `cargo clippy --workspace --all-targets -- -D warnings`
Run: `cargo test --workspace`
Expected: все зелёные, включая 3 новых integration-теста.

- [x] **Step 7: коммит**

```bash
git add packages/api/src/api/errors.rs packages/api/src/api/handlers/revisions.rs packages/api/src/api/handlers/mod.rs packages/api/src/api/mod.rs packages/api/src/main.rs packages/api/tests/revisions_api.rs packages/api/Cargo.toml
git commit -m "#45 Expose revision history API with env-configurable depth"
```

---

### Task 3: ADR-011, документация, полные проверки, PR

**Files:**
- Modify: `docs/adr.md` (+ ADR-011)
- Modify: `packages/api/AGENTS.md`
- Modify: `AGENTS.md`
- Modify: `README.md` (строка API)

- [x] **Step 1: ADR-011 в конец `docs/adr.md`**

```markdown
---

## ADR-011: История ревизий аннотаций — полные копии, монотонные номера, лимит через env

**Status:** Accepted  
**Date:** 2026-10-14  

### Context

Каждое автосохранение затирало предыдущую версию документа (issue #45). Нужны история
с чтением через API и настраиваемая глубина; UI истории — отдельная будущая задача.

### Decision

- Таблица `annotation_revisions`: полная копия документа на save, PK `(scene_id, revision)`.
  Не diff: документы мелкие (~10–50 КБ, только кубоиды); реконструкция цепочек патчей
  не окупается и добавляет класс отказов.
- Ревизия пишется и чистится в транзакции `save()`; номера монотонны, после очистки
  в начале истории «дырки» (номер — identity, не позиция).
- Лимит: env `ANNOTATION_REVISION_LIMIT` (u32, дефолт 50, 0 = безлимит), fail-fast при
  невалидном значении.
- Отката-эндпоинта нет: restore-as-new-revision через обычный POST (как в CVAT) —
  откат сам становится ревизией.
- Бэкфилл legacy-документов (БД до 0003) — идемпотентный шаг в `connect()`,
  а не SQL-миграция: покрывается unit-тестом.
- API: `GET /api/annotations/{scene_id}/revisions` (метаданные, revision DESC),
  `GET .../revisions/{n}` (полный документ; 404 «Ревизия не найдена»).

### Consequences

- ✅ История готова для UI (M9) без доработки backend; откат — без нового write-API.
- ✅ Трейт `AnnotationRepository` расширен — PostgreSQL-переход (M10) локализован.
- ⚠️ Безлимит (`0`) линейно растит БД — осознанная опция, дефолт 50 защищает.
```

- [x] **Step 2: `packages/api/AGENTS.md`**

В «## API (MVP)» после `DELETE /api/scenes/{id}`:

```markdown
- `GET /api/annotations/{scene_id}/revisions` — история ревизий (RevisionSummary[], revision DESC)
- `GET /api/annotations/{scene_id}/revisions/{n}` — документ ревизии (404 «Ревизия не найдена»)
```

В блок «Структура» migrations-строку дополнить: `migrations/ # sqlx-миграции (0001_init.sql … 0003_annotation_revisions.sql), применяются при старте`.

В «Run» после DATABASE_URL-примечания (строка main.rs): `main.rs # env: DATABASE_URL (sqlite:./storage/pca.db), PORT (8080), ANNOTATION_REVISION_LIMIT (50; 0 = безлимит)`.

- [x] **Step 3: корневой `AGENTS.md`**

M6-строка таблицы:

```markdown
| [M6](https://github.com/radik-dav/point-cloud-app/milestone/6) | Сцены и хранение: SQLite (сделано: #42), реестр сцен (сделано: #43), валидация документов (сделано: #44), ревизии (сделано: #45) |
```

«Не реализовано сейчас»:

```markdown
Не реализовано сейчас: HuggingFace-импорт, прочие типы
аннотаций (кроме cuboid), multi-user, review workflow, Potree/LOD, CQRS.
```

Env-секция backend:

```markdown
- Backend: `DATABASE_URL` (по умолчанию `sqlite:./storage/pca.db`), `PORT` (8080), `ANNOTATION_REVISION_LIMIT` (по умолчанию 50; 0 = безлимит).
```

- [x] **Step 4: `README.md`** — строку `packages/api` в таблице архитектуры дополнить эндпоинтами:

```markdown
| `packages/api` | Rust, Axum 8, sqlx (SQLite) | REST API: `POST /api/annotations`, `GET /api/annotations/{scene_id}`, `GET /api/annotations/{scene_id}/revisions[/{n}]`, `GET /api/scenes`, `DELETE /api/scenes/{id}`; хранилище SQLite |
```

- [x] **Step 5: полные проверки из корня (отдельными командами)**

Run: `corepack pnpm agent:check` (без пайпов, проверить exit code)
Run: `corepack pnpm -F web test:e2e`
Expected: зелёные, e2e без изменений (поведение UI не менялось).

- [x] **Step 6: коммит, push, PR**

```bash
git add docs/adr.md packages/api/AGENTS.md AGENTS.md README.md docs/superpowers/plans/2026-10-14-revision-history.md
git commit -m "#45 Add ADR-011 and refresh docs for revision history"
git push -u origin 45-revision-history
```

PR: `gh pr create --title "#45 Keep annotation revision history" --body-file <tmp>` с «Closes #45», чек-листом по шаблону и разделом «Как проверять» (agent:check, e2e, curl-примеры списка и ревизии, примечание про бэкфилл в `connect()` вместо SQL-миграции). Дождаться CI (`gh pr checks --watch`). Мерж — только по команде пользователя.

---

## Self-review плана (проведён автором)

- **Spec coverage:** таблица (Task 1 Step 1), save+очистка+монотонность (Step 4), лимит env дефолт 50/0 (Steps 5, Task 2 Step 4), оба GET (Task 2), RevisionNotFound→404 (Task 2 Step 1), каскад delete (Task 1 Step 4), бэкфилл (Task 1 Step 4 + тест), unit+integration тесты, docs+ADR (Task 3). Не-цели не реализуются.
- **Отклонение от спеки (заявлено):** бэкфилл перенесён из SQL-миграции 0003 в идемпотентный шаг `connect()` — ради unit-тестируемости (ручная подделка `_sqlx_migrations` хрупка). В миграции остаётся только CREATE TABLE. Зафиксировать в PR.
- **Type consistency:** сигнатуры `list_revisions`/`load_revision`/`RevisionSummary`/`build_app(url, limit)`/`connect(url, limit)` одинаковы в определениях (Task 1) и использованиях (Tasks 1–2). `DEFAULT_REVISION_LIMIT: u32 = 50` — в `lib.rs`, используется в main.rs, import-storage и тестах.
- **Существующие тесты:** `post_twice_increments_revision` (annotations_api) не меняет смысла — счётчик инкрементируется как раньше; схемно-невалидные документы в unit-тестах sqlite.rs допустимы (репозиторий схему не проверяет — валидация на API-слое, #44), новые тесты используют схемно-валидные документы для единообразия.
- **Край:** `threshold = revision - limit <= 0` при первых saves — DELETE не сработает (revision >= 1), безопасно.
