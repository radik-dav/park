# Annotation API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Добавить MVP REST API для сохранения и загрузки аннотаций сцены на Rust/Axum и подключить фронтенд к этому API вместо `localStorage`-потока.

**Architecture:** Бэкенд остаётся маленьким: `lib.rs` собирает `Router`, `storage/annotation_store.rs` отвечает за JSON-файлы на диске, `api/handlers/annotations.rs` маппит HTTP на storage. На фронтенде фича `autosave-annotations` получает HTTP-клиент и маппер `pca-annotation.v1 -> CuboidAnnotation[]`, после чего autosave/restore работают через API по ключу `sceneFileName`.

**Tech Stack:** Rust 2024, Axum 0.8, Tokio, Serde JSON, tower-http CORS, React 19, TypeScript, Vitest.

---

### Task 1: Подготовить backend-контракт и красные тесты

**Files:**
- Modify: `packages/api/Cargo.toml`
- Create: `packages/api/src/lib.rs`
- Create: `packages/api/src/api/mod.rs`
- Create: `packages/api/src/api/handlers/mod.rs`
- Create: `packages/api/src/storage/mod.rs`
- Create: `packages/api/tests/annotations_api.rs`

- [ ] **Step 1: Добавить зависимости для CORS, тестов и безопасного имени файла**

```toml
[dependencies]
axum = { version = "0.8", features = ["macros"] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tokio = { version = "1", features = ["full"] }
tower-http = { version = "0.6", features = ["cors"] }
percent-encoding = "2"
tracing = "0.1"
tracing-subscriber = { version = "0.3", features = ["env-filter"] }

[dev-dependencies]
tower = { version = "0.5", features = ["util"] }
tempfile = "3"
```

- [ ] **Step 2: Создать минимальные модули, чтобы интеграционный тест собирался**

```rust
// packages/api/src/lib.rs
pub mod api;
pub mod storage;

use std::path::PathBuf;

use axum::Router;

#[derive(Clone, Debug)]
pub struct AppState {
    pub storage_root: PathBuf,
}

pub fn build_app(storage_root: PathBuf) -> Router {
    let state = AppState { storage_root };
    api::router(state)
}
```

```rust
// packages/api/src/api/mod.rs
use axum::Router;

use crate::AppState;

pub mod handlers;

pub fn router(state: AppState) -> Router {
    Router::new().with_state(state)
}
```

```rust
// packages/api/src/api/handlers/mod.rs
pub mod annotations;
```

```rust
// packages/api/src/storage/mod.rs
pub mod annotation_store;
```

- [ ] **Step 3: Написать падающий integration test на сохранение и чтение**

```rust
// packages/api/tests/annotations_api.rs
use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use pca_api::build_app;
use serde_json::{json, Value};
use tempfile::tempdir;
use tower::ServiceExt;

fn sample_document(scene_file_name: &str) -> Value {
    json!({
        "formatVersion": "1.0.0",
        "scene": {
            "id": scene_file_name,
            "name": scene_file_name,
            "sourcePointCloud": {
                "relativePath": scene_file_name,
                "format": "pcd"
            },
            "metadata": {
                "lengthUnit": "m",
                "upAxis": "z"
            }
        },
        "objects": []
    })
}

#[tokio::test]
async fn post_then_get_annotations_roundtrip() {
    let dir = tempdir().expect("tempdir");
    let app = build_app(dir.path().to_path_buf());

    let payload = sample_document("scene-a.pcd");

    let post_response = app
        .clone()
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .body(Body::from(payload.to_string()))
                .expect("request"),
        )
        .await
        .expect("response");

    assert_eq!(post_response.status(), StatusCode::OK);

    let get_response = app
        .oneshot(
            Request::get("/api/annotations/scene-a.pcd")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");

    assert_eq!(get_response.status(), StatusCode::OK);
}
```

- [ ] **Step 4: Добавить ещё два красных кейса: `400` и `404`**

```rust
#[tokio::test]
async fn post_without_relative_path_returns_bad_request() {
    let dir = tempdir().expect("tempdir");
    let app = build_app(dir.path().to_path_buf());

    let payload = json!({
        "formatVersion": "1.0.0",
        "scene": {
            "id": "broken",
            "sourcePointCloud": { "format": "pcd" }
        },
        "objects": []
    });

    let response = app
        .oneshot(
            Request::post("/api/annotations")
                .header("content-type", "application/json")
                .body(Body::from(payload.to_string()))
                .expect("request"),
        )
        .await
        .expect("response");

    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn get_unknown_scene_returns_not_found() {
    let dir = tempdir().expect("tempdir");
    let app = build_app(dir.path().to_path_buf());

    let response = app
        .oneshot(
            Request::get("/api/annotations/missing.pcd")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");

    assert_eq!(response.status(), StatusCode::NOT_FOUND);
}
```

- [ ] **Step 5: Запустить backend-тесты и убедиться, что они падают по ожидаемой причине**

Run: `cd packages/api && cargo test --test annotations_api`

Expected: сборка или тесты падают из-за отсутствующих `POST /api/annotations` и `GET /api/annotations/:scene_id`.

- [ ] **Step 6: Commit**

```bash
git add packages/api/Cargo.toml packages/api/src/lib.rs packages/api/src/api/mod.rs packages/api/src/api/handlers/mod.rs packages/api/src/storage/mod.rs packages/api/tests/annotations_api.rs
git commit -m "test: add failing annotation api backend coverage"
```

### Task 2: Реализовать backend storage, handlers и CORS

**Files:**
- Modify: `packages/api/src/lib.rs`
- Modify: `packages/api/src/api/mod.rs`
- Create: `packages/api/src/api/errors.rs`
- Create: `packages/api/src/api/handlers/annotations.rs`
- Create: `packages/api/src/storage/annotation_store.rs`
- Modify: `packages/api/src/main.rs`

- [ ] **Step 1: Реализовать файловое хранилище с безопасным именем файла**

```rust
// packages/api/src/storage/annotation_store.rs
use std::path::{Path, PathBuf};

use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use serde_json::Value;
use tokio::fs;

#[derive(Clone, Debug)]
pub struct AnnotationStore {
    root: PathBuf,
}

impl AnnotationStore {
    pub fn new(storage_root: PathBuf) -> Self {
        Self {
            root: storage_root.join("annotations"),
        }
    }

    pub async fn save(&self, document: &Value) -> Result<Value, AnnotationStoreError> {
        let scene_id = extract_scene_id(document)?;
        fs::create_dir_all(&self.root).await.map_err(AnnotationStoreError::Io)?;
        let path = self.path_for_scene(&scene_id);
        let bytes = serde_json::to_vec_pretty(document).map_err(AnnotationStoreError::Serialize)?;
        fs::write(path, bytes).await.map_err(AnnotationStoreError::Io)?;
        Ok(document.clone())
    }

    pub async fn load(&self, scene_id: &str) -> Result<Value, AnnotationStoreError> {
        let path = self.path_for_scene(scene_id);
        let bytes = fs::read(path).await.map_err(AnnotationStoreError::Io)?;
        serde_json::from_slice(&bytes).map_err(AnnotationStoreError::Deserialize)
    }

    fn path_for_scene(&self, scene_id: &str) -> PathBuf {
        let safe = utf8_percent_encode(scene_id, NON_ALPHANUMERIC).to_string();
        self.root.join(format!("{safe}.json"))
    }
}
```

- [ ] **Step 2: Добавить typed helper и ошибки storage-слоя**

```rust
#[derive(Debug, thiserror::Error)]
pub enum AnnotationStoreError {
    #[error("В документе аннотаций отсутствует scene.sourcePointCloud.relativePath")]
    MissingSceneId,
    #[error("Не удалось сериализовать JSON аннотаций: {0}")]
    Serialize(serde_json::Error),
    #[error("Не удалось прочитать JSON аннотаций: {0}")]
    Deserialize(serde_json::Error),
    #[error("Ошибка файловой системы: {0}")]
    Io(std::io::Error),
}

fn extract_scene_id(document: &Value) -> Result<String, AnnotationStoreError> {
    document
        .get("scene")
        .and_then(|scene| scene.get("sourcePointCloud"))
        .and_then(|source| source.get("relativePath"))
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty())
        .map(ToOwned::to_owned)
        .ok_or(AnnotationStoreError::MissingSceneId)
}
```

- [ ] **Step 3: Преобразовать storage-ошибки в HTTP-ответы**

```rust
// packages/api/src/api/errors.rs
use axum::{
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde_json::json;

use crate::storage::annotation_store::AnnotationStoreError;

pub enum ApiError {
    BadRequest(String),
    NotFound(String),
    Internal(String),
}

impl From<AnnotationStoreError> for ApiError {
    fn from(value: AnnotationStoreError) -> Self {
        match value {
            AnnotationStoreError::MissingSceneId => {
                Self::BadRequest("В документе аннотаций отсутствует путь к сцене".to_string())
            }
            AnnotationStoreError::Io(error) if error.kind() == std::io::ErrorKind::NotFound => {
                Self::NotFound("Аннотации для сцены не найдены".to_string())
            }
            AnnotationStoreError::Serialize(error)
            | AnnotationStoreError::Deserialize(error) => Self::Internal(error.to_string()),
            AnnotationStoreError::Io(error) => Self::Internal(error.to_string()),
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, message) = match self {
            Self::BadRequest(message) => (StatusCode::BAD_REQUEST, message),
            Self::NotFound(message) => (StatusCode::NOT_FOUND, message),
            Self::Internal(message) => (StatusCode::INTERNAL_SERVER_ERROR, message),
        };

        (status, Json(json!({ "error": message }))).into_response()
    }
}
```

- [ ] **Step 4: Реализовать handlers и подключить их в router**

```rust
// packages/api/src/api/handlers/annotations.rs
use axum::{
    extract::{Path, State},
    Json,
};
use serde_json::Value;

use crate::{
    api::errors::ApiError,
    storage::annotation_store::AnnotationStore,
    AppState,
};

pub async fn save_annotations(
    State(state): State<AppState>,
    Json(document): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    let store = AnnotationStore::new(state.storage_root.clone());
    let saved = store.save(&document).await?;
    Ok(Json(saved))
}

pub async fn get_annotations(
    State(state): State<AppState>,
    Path(scene_id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let store = AnnotationStore::new(state.storage_root.clone());
    let loaded = store.load(&scene_id).await?;
    Ok(Json(loaded))
}
```

```rust
// packages/api/src/api/mod.rs
use axum::{routing::{get, post}, Router};
use tower_http::cors::{Any, CorsLayer};

use crate::AppState;

pub mod errors;
pub mod handlers;

pub fn router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([axum::http::Method::GET, axum::http::Method::POST])
        .allow_headers([axum::http::header::CONTENT_TYPE]);

    Router::new()
        .route("/api/annotations", post(handlers::annotations::save_annotations))
        .route("/api/annotations/{scene_id}", get(handlers::annotations::get_annotations))
        .layer(cors)
        .with_state(state)
}
```

- [ ] **Step 5: Вынести запуск сервера в `main.rs`**

```rust
// packages/api/src/main.rs
use std::{env, net::SocketAddr, path::PathBuf};

use pca_api::build_app;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    tracing_subscriber::fmt::init();

    let storage_root = env::var("STORAGE_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("./storage"));
    let port = env::var("PORT")
        .ok()
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(8080);

    let listener = tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], port))).await?;
    axum::serve(listener, build_app(storage_root)).await?;
    Ok(())
}
```

- [ ] **Step 6: Запустить backend-тесты и убедиться, что они проходят**

Run: `cd packages/api && cargo test --test annotations_api`

Expected: `3 passed; 0 failed`

- [ ] **Step 7: Запустить полный backend-чек**

Run: `cd packages/api && cargo test && cargo clippy -- -D warnings`

Expected: все тесты зелёные, `clippy` без warning-ов.

- [ ] **Step 8: Commit**

```bash
git add packages/api/src/lib.rs packages/api/src/api/mod.rs packages/api/src/api/errors.rs packages/api/src/api/handlers/annotations.rs packages/api/src/storage/annotation_store.rs packages/api/src/main.rs
git commit -m "feat: add annotation persistence api"
```

### Task 3: Добавить frontend API client и красные тесты на загрузку/сохранение

**Files:**
- Create: `packages/web/src/features/autosave-annotations/api/annotation-api.ts`
- Create: `packages/web/src/features/autosave-annotations/api/annotation-api.test.ts`
- Create: `packages/web/src/features/autosave-annotations/model/map-annotation-v1-to-cuboids.ts`
- Create: `packages/web/src/features/autosave-annotations/model/map-annotation-v1-to-cuboids.test.ts`

- [ ] **Step 1: Написать падающий тест на `saveAnnotations`**

```ts
// packages/web/src/features/autosave-annotations/api/annotation-api.test.ts
import { afterEach, describe, expect, it, vi } from 'vitest'

import { saveAnnotations } from './annotation-api'

describe('saveAnnotations', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('отправляет POST /api/annotations с JSON-документом', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    vi.stubGlobal('fetch', fetchMock)

    await saveAnnotations({ formatVersion: '1.0.0' })

    expect(fetchMock).toHaveBeenCalledWith('/api/annotations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ formatVersion: '1.0.0' }),
    })
  })
})
```

- [ ] **Step 2: Добавить падающий тест на `loadAnnotations` и `404 -> null`**

```ts
import { afterEach, describe, expect, it, vi } from 'vitest'

import { loadAnnotations } from './annotation-api'

describe('loadAnnotations', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('запрашивает GET /api/annotations/:sceneId', async () => {
    const payload = { scene: { sourcePointCloud: { relativePath: 'demo.pcd' } }, objects: [] }
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    vi.stubGlobal('fetch', fetchMock)

    await loadAnnotations('demo.pcd')

    expect(fetchMock).toHaveBeenCalledWith('/api/annotations/demo.pcd')
  })

  it('возвращает null при 404', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })))

    await expect(loadAnnotations('missing.pcd')).resolves.toBeNull()
  })
})
```

- [ ] **Step 3: Написать падающий тест на обратный маппинг `annotation.v1 -> CuboidAnnotation[]`**

```ts
// packages/web/src/features/autosave-annotations/model/map-annotation-v1-to-cuboids.test.ts
import { describe, expect, it } from 'vitest'

import { mapAnnotationV1ToCuboids } from './map-annotation-v1-to-cuboids'

describe('mapAnnotationV1ToCuboids', () => {
  it('маппит cuboid-объекты в store-модель', () => {
    const cuboids = mapAnnotationV1ToCuboids({
      formatVersion: '1.0.0',
      scene: {
        id: 'scene-1',
        name: 'scene-1',
        sourcePointCloud: { relativePath: 'scene-1.pcd', format: 'pcd' },
        metadata: { lengthUnit: 'm', upAxis: 'z' },
      },
      objects: [
        {
          id: 'cuboid-1',
          class: { label: 'Авто' },
          shape: {
            type: 'cuboid',
            cuboid: {
              center: { x: 1, y: 2, z: 3 },
              size: { x: 4, y: 5, z: 6 },
              rotation: {
                type: 'euler-xyz-radians',
                eulerXyz: { x: 0.1, y: 0.2, z: 0.3 },
              },
            },
          },
        },
      ],
    })

    expect(cuboids).toEqual([
      {
        id: 'cuboid-1',
        className: 'Авто',
        position: [1, 2, 3],
        rotation: [0.1, 0.2, 0.3],
        scale: [4, 5, 6],
      },
    ])
  })
})
```

- [ ] **Step 4: Запустить frontend-тесты и убедиться, что они падают**

Run: `corepack pnpm -F web test -- src/features/autosave-annotations/api/annotation-api.test.ts src/features/autosave-annotations/model/map-annotation-v1-to-cuboids.test.ts`

Expected: тесты падают из-за отсутствующих функций `saveAnnotations`, `loadAnnotations`, `mapAnnotationV1ToCuboids`.

- [ ] **Step 5: Commit**

```bash
git add packages/web/src/features/autosave-annotations/api/annotation-api.test.ts packages/web/src/features/autosave-annotations/model/map-annotation-v1-to-cuboids.test.ts
git commit -m "test: add failing frontend annotation api coverage"
```

### Task 4: Реализовать frontend API-слой и перевести autosave/restore на HTTP

**Files:**
- Create: `packages/web/src/features/autosave-annotations/api/annotation-api.ts`
- Create: `packages/web/src/features/autosave-annotations/model/map-annotation-v1-to-cuboids.ts`
- Modify: `packages/web/src/features/autosave-annotations/model/bind-annotation-autosave.ts`
- Modify: `packages/web/src/features/autosave-annotations/model/restore-scene-annotations.ts`
- Modify: `packages/web/src/features/autosave-annotations/model/use-annotation-autosave.ts`
- Modify: `packages/web/src/features/autosave-annotations/model/autosave-integration.test.ts`
- Modify: `packages/web/src/features/autosave-annotations/model/restore-scene-annotations.test.ts`
- Modify: `packages/web/src/main.tsx`
- Modify: `packages/web/src/features/autosave-annotations/index.ts`

- [ ] **Step 1: Реализовать HTTP-клиент**

```ts
// packages/web/src/features/autosave-annotations/api/annotation-api.ts
export async function saveAnnotations<TDocument extends object>(document: TDocument): Promise<TDocument> {
  const response = await fetch('/api/annotations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(document),
  })

  if (!response.ok) {
    throw new Error('Не удалось сохранить аннотации сцены')
  }

  return (await response.json()) as TDocument
}

export async function loadAnnotations<TDocument extends object>(sceneId: string): Promise<TDocument | null> {
  const response = await fetch(`/api/annotations/${encodeURIComponent(sceneId)}`)

  if (response.status === 404) {
    return null
  }

  if (!response.ok) {
    throw new Error('Не удалось загрузить аннотации сцены')
  }

  return (await response.json()) as TDocument
}
```

- [ ] **Step 2: Реализовать обратный маппинг из exchange-формата**

```ts
// packages/web/src/features/autosave-annotations/model/map-annotation-v1-to-cuboids.ts
import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import type { AnnotationV1 } from '@/features/export-annotation'

export function mapAnnotationV1ToCuboids(document: AnnotationV1): readonly CuboidAnnotation[] {
  return document.objects
    .filter((object) => object.shape.type === 'cuboid')
    .map((object) => ({
      id: object.id,
      className: object.class.label,
      position: [
        object.shape.cuboid.center.x,
        object.shape.cuboid.center.y,
        object.shape.cuboid.center.z,
      ] as const,
      rotation: [
        object.shape.cuboid.rotation.eulerXyz.x,
        object.shape.cuboid.rotation.eulerXyz.y,
        object.shape.cuboid.rotation.eulerXyz.z,
      ] as const,
      scale: [
        object.shape.cuboid.size.x,
        object.shape.cuboid.size.y,
        object.shape.cuboid.size.z,
      ] as const,
    }))
}
```

- [ ] **Step 3: Сделать autosave асинхронным через injected `persistAnnotations`**

```ts
// packages/web/src/features/autosave-annotations/model/bind-annotation-autosave.ts
export interface BindAnnotationAutosaveOptions {
  getFileName: () => string | null
  getCuboids: () => readonly CuboidAnnotation[]
  subscribeCuboids: (listener: () => void) => () => void
  persistAnnotations: (fileName: string, cuboids: readonly CuboidAnnotation[]) => Promise<void>
  onUnsaved: () => void
  onSaved: () => void
  shouldSkipPersist?: () => boolean
}

export function bindAnnotationAutosave(options: BindAnnotationAutosaveOptions): () => void {
  let previousSerialized = serializeCuboids(options.getCuboids())
  let persistSequence = Promise.resolve()

  return options.subscribeCuboids(() => {
    const fileName = options.getFileName()
    const cuboids = options.getCuboids()
    const nextSerialized = serializeCuboids(cuboids)

    if (options.shouldSkipPersist?.() === true || nextSerialized === previousSerialized) {
      previousSerialized = nextSerialized
      return
    }

    previousSerialized = nextSerialized
    if (fileName === null) {
      return
    }

    options.onUnsaved()
    persistSequence = persistSequence
      .then(() => options.persistAnnotations(fileName, cuboids))
      .then(() => {
        options.onSaved()
      })
      .catch(() => {
        // статус остаётся unsaved, чтобы пользователь видел, что синхронизация не завершилась
      })
  })
}
```

- [ ] **Step 4: Подключить `mapToAnnotationV1` и API в hook autosave**

```ts
// packages/web/src/features/autosave-annotations/model/use-annotation-autosave.ts
import { mapToAnnotationV1 } from '@/features/export-annotation'
import { usePointCloudViewerStore } from '@/widgets/point-cloud-viewer'

import { saveAnnotations } from '../api/annotation-api'

persistAnnotations: async (fileName, cuboids) => {
  const sceneId = fileName
  const scene = usePointCloudViewerStore.getState().scene
  if (scene === null) {
    return
  }

  const document = mapToAnnotationV1({
    cuboids,
    sceneId,
    fileName,
    format: scene.format,
  })

  await saveAnnotations(document)
}
```

- [ ] **Step 5: Перевести restore на API и обновить тесты**

```ts
// packages/web/src/features/autosave-annotations/model/restore-scene-annotations.ts
import type { AnnotationV1 } from '@/features/export-annotation'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'

import { loadAnnotations } from '../api/annotation-api'
import { setAnnotationRestoreInProgress } from './annotation-autosave-guard'
import { mapAnnotationV1ToCuboids } from './map-annotation-v1-to-cuboids'
import { useAnnotationSaveStatusStore } from './use-annotation-save-status-store'

export async function restoreSceneAnnotations(sceneFileName: string): Promise<boolean> {
  const document = await loadAnnotations<AnnotationV1>(sceneFileName)
  if (document === null) {
    useAnnotationSaveStatusStore.getState().markSaved()
    return false
  }

  setAnnotationRestoreInProgress(true)
  try {
    useCuboidAnnotationStore.getState().replaceCuboids(mapAnnotationV1ToCuboids(document))
    useAnnotationSaveStatusStore.getState().markSaved()
    return true
  } finally {
    setAnnotationRestoreInProgress(false)
  }
}
```

- [ ] **Step 6: Обновить `main.tsx` под async restore**

```ts
// packages/web/src/main.tsx
restoreAnnotationsForScene: (fileName: string) => {
  void restoreSceneAnnotations(fileName)
},
```

- [ ] **Step 7: Обновить публичный API фичи autosave**

```ts
// packages/web/src/features/autosave-annotations/index.ts
export { restoreSceneAnnotations } from './model/restore-scene-annotations'
export {
  useAnnotationAutosave,
  runWithAnnotationAutosaveSuppressed,
} from './model/use-annotation-autosave'
export { useAnnotationSaveStatusStore } from './model/use-annotation-save-status-store'
```

- [ ] **Step 8: Запустить точечные frontend-тесты и добиться зелёного статуса**

Run: `corepack pnpm -F web test -- src/features/autosave-annotations/api/annotation-api.test.ts src/features/autosave-annotations/model/map-annotation-v1-to-cuboids.test.ts src/features/autosave-annotations/model/restore-scene-annotations.test.ts src/features/autosave-annotations/model/autosave-integration.test.ts`

Expected: все тесты зелёные.

- [ ] **Step 9: Запустить typecheck и lint web-пакета**

Run: `corepack pnpm -F web typecheck && corepack pnpm -F web lint`

Expected: `tsc` и ESLint завершаются без ошибок.

- [ ] **Step 10: Commit**

```bash
git add packages/web/src/features/autosave-annotations packages/web/src/main.tsx
git commit -m "feat: connect annotation autosave to backend api"
```

### Task 5: Обновить README и выполнить сквозную проверку

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Обновить раздел backend в README**

```md
## Бэкенд (Rust, `packages/api`)

Запуск:

    cd packages/api
    cargo run

По умолчанию сервер слушает `http://localhost:8080` и использует `STORAGE_PATH=./storage`.

MVP API аннотаций:

- `POST /api/annotations` — сохранить JSON-документ аннотаций сцены;
- `GET /api/annotations/:scene_id` — загрузить ранее сохранённый JSON-документ;
- файлы сохраняются в `STORAGE_PATH/annotations`.
```

- [ ] **Step 2: Запустить итоговую verification-команду**

Run: `cd packages/api && cargo test && cargo clippy -- -D warnings && cd ../.. && corepack pnpm -F web test && corepack pnpm -F web typecheck && corepack pnpm -F web lint`

Expected: все проверки зелёные, без warning-ов.

- [ ] **Step 3: Выполнить ручную dev-проверку**

Run backend: `cd packages/api && cargo run`

Run frontend: `corepack pnpm -F web dev`

Manual flow:

```text
1. Открыть http://localhost:5173
2. Импортировать point cloud сцену
3. Добавить один cuboid
4. Убедиться, что backend получил POST /api/annotations
5. Перезагрузить страницу
6. Импортировать ту же сцену повторно
7. Убедиться, что фронтенд запрашивает GET /api/annotations/:scene_id и восстанавливает cuboid
```

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs: describe annotation persistence api"
```
