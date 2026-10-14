# Backend Schema Validation (#44) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `POST /api/annotations` отклоняет документы, не соответствующие `docs/schemas/pca-annotation.v1.schema.json`, ответом 422 с русским каркасом и перечнем нарушений.

**Architecture:** переиспользуемый модуль `application/validation.rs` (схема встроена через `include_str!`, валидатор компилируется один раз в `OnceLock`); вызов — из обработчика `save_annotations` до `repo.save`; хранилище и трейт `AnnotationRepository` не меняются. Задел под HuggingFace-импорт (M8): модуль подключается одной строкой.

**Tech Stack:** Rust 2024, axum 0.8, `jsonschema = 0.42` (`default-features = false`), serde_json, sqlx (SQLite).

**Spec:** `docs/superpowers/specs/2026-10-14-backend-schema-validation-design.md`

## Global Constraints

- Rust: clippy без warnings, `cargo fmt` обязателен; `unwrap()`/`expect()` запрещены workspace-lints в прод-коде (в тестах — `#![allow(clippy::unwrap_used, clippy::expect_used)]`).
- Пользовательские сообщения об ошибках — на русском; детали крейта `jsonschema` — на английском (осознанное решение спеки).
- Проверки гонять отдельными командами: `cargo fmt --all` → `cargo fmt --all --check` → `cargo clippy --workspace --all-targets -- -D warnings` → `cargo test --workspace`. Никаких `| grep` в цепочке перед коммитом.
- Коммит-месседжи: `#44 <что сделано>` (en).
- Ветка: `44-backend-schema-validation` (уже создана от main).

---

### Task 1 (backend): модуль `application/validation.rs` + зависимость jsonschema

**Files:**
- Modify: `packages/api/Cargo.toml` (dependency)
- Modify: `packages/api/src/application/mod.rs`
- Create: `packages/api/src/application/validation.rs` (код + unit-тесты)

**Interfaces:**
- Produces: `ValidationFailure { Invalid(Vec<String>), SchemaBroken(String) }`, `validate_annotation_document(&Value) -> Result<(), ValidationFailure>`, `format_validation_error_message(&[String]) -> String`. Task 2 опирается на эти имена.

- [ ] **Step 1: зависимость в `packages/api/Cargo.toml`**

В секцию `[dependencies]` (между `chrono` и `reqwest`, алфавитный порядок):

```toml
jsonschema = { version = "0.42", default-features = false }
```

Run: `cargo fetch` — подтянуть крейт и обновить `Cargo.lock`.

- [ ] **Step 2: `packages/api/src/application/mod.rs`**

```rust
pub mod repository;
pub mod validation;
```

- [ ] **Step 3: `packages/api/src/application/validation.rs` — полный код**

ВАЖНО про пути `include_str!`: файл лежит в `packages/api/src/application/`, до корня репозитория — четыре `..` (`application → src → api → packages → root`).

```rust
//! Серверная валидация документов аннотаций по exchange-схеме v1 (issue #44).
//! Переиспользуемый модуль: вызывается из API-слоя (POST /api/annotations)
//! и в будущем — из HuggingFace-импорта (M8).

use std::sync::OnceLock;

use jsonschema::Validator;
use serde_json::Value;

/// Встроенная схема — единый источник правды в docs/schemas/, без runtime-файлов.
const SCHEMA_JSON: &str = include_str!("../../../../docs/schemas/pca-annotation.v1.schema.json");

/// Сколько нарушений попадает в сообщение; хвост сворачивается в «… и ещё K».
const MAX_REPORTED_ERRORS: usize = 10;

/// Результат отказа валидации документа.
#[derive(Debug)]
pub enum ValidationFailure {
    /// Документ не соответствует схеме: сообщения вида «<путь> — <причина>».
    Invalid(Vec<String>),
    /// Встроенная схема не компилируется — дефект сборки, а не запроса (маппится в 500).
    SchemaBroken(String),
}

fn compiled_validator() -> Result<&'static Validator, String> {
    static VALIDATOR: OnceLock<Result<Validator, String>> = OnceLock::new();
    VALIDATOR
        .get_or_init(|| {
            let schema: Value = serde_json::from_str(SCHEMA_JSON)
                .map_err(|error| format!("встроенная схема v1 не парсится: {error}"))?;
            jsonschema::validator_for(&schema)
                .map_err(|error| format!("встроенная схема v1 не компилируется: {error}"))
        })
        .as_ref()
        .map_err(Clone::clone)
}

/// Проверяет документ по схеме аннотаций v1 (draft-07 определяется из `$schema`).
pub fn validate_annotation_document(document: &Value) -> Result<(), ValidationFailure> {
    let validator = compiled_validator().map_err(ValidationFailure::SchemaBroken)?;

    let errors: Vec<String> = validator
        .iter_errors(document)
        .map(|error| {
            let path = error.instance_path.to_string();
            let path = if path.is_empty() { "/".to_string() } else { path };
            format!("{path} — {error}")
        })
        .collect();

    if errors.is_empty() {
        Ok(())
    } else {
        Err(ValidationFailure::Invalid(errors))
    }
}

/// Склонение «ошибка/ошибки/ошибок» для русского счётчика.
fn errors_word(count: usize) -> &'static str {
    let rem100 = count % 100;
    if (11..=14).contains(&rem100) {
        return "ошибок";
    }
    match count % 10 {
        1 => "ошибка",
        2..=4 => "ошибки",
        _ => "ошибок",
    }
}

/// Текст ответа 422: русский заголовок со счётчиком + перечень нарушений (≤ 10).
pub fn format_validation_error_message(errors: &[String]) -> String {
    let total = errors.len();
    let mut message = format!(
        "Документ не соответствует схеме аннотаций v1 ({total} {})",
        errors_word(total)
    );
    for error in errors.iter().take(MAX_REPORTED_ERRORS) {
        message.push_str("\n• ");
        message.push_str(error);
    }
    let remaining = total.saturating_sub(MAX_REPORTED_ERRORS);
    if remaining > 0 {
        message.push_str(&format!(
            "\n• … и ещё {remaining} {}",
            errors_word(remaining)
        ));
    }
    message
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use serde_json::{Value, json};

    use super::{
        ValidationFailure, format_validation_error_message, validate_annotation_document,
    };

    fn invalid_errors(document: &Value) -> Vec<String> {
        match validate_annotation_document(document) {
            Err(ValidationFailure::Invalid(errors)) => errors,
            other => panic!("ожидалась ошибка валидации, получено: {other:?}"),
        }
    }

    #[test]
    fn accepts_example_annotation_document() {
        let document: Value =
            serde_json::from_str(include_str!("../../../../examples/annotation-v1.json"))
                .expect("example doc parses");
        assert!(
            validate_annotation_document(&document).is_ok(),
            "examples/annotation-v1.json обязан проходить схему v1"
        );
    }

    #[test]
    fn accepts_frontend_autosave_payload_shape() {
        // Зеркало документа, который собирает mapToAnnotationV1 (автосейв frontend).
        let document = json!({
            "formatVersion": "1.0.0",
            "scene": {
                "id": "demo.pcd",
                "sourcePointCloud": { "relativePath": "demo.pcd", "format": "pcd" }
            },
            "objects": [
                {
                    "id": "cuboid-1",
                    "class": { "label": "Транспорт" },
                    "shape": {
                        "type": "cuboid",
                        "cuboid": {
                            "center": { "x": 1.0, "y": 2.0, "z": 3.0 },
                            "size": { "x": 4.0, "y": 2.0, "z": 1.5 },
                            "rotation": {
                                "type": "euler-xyz-radians",
                                "eulerXyz": { "x": 0.0, "y": 0.0, "z": 0.5 }
                            }
                        }
                    }
                }
            ]
        });
        assert!(validate_annotation_document(&document).is_ok());
    }

    #[test]
    fn rejects_missing_format_version() {
        let document = json!({
            "scene": { "id": "s", "sourcePointCloud": { "relativePath": "s.pcd" } },
            "objects": []
        });
        let errors = invalid_errors(&document);
        assert!(
            errors.iter().any(|error| error.contains("formatVersion")),
            "ошибки должны упоминать formatVersion: {errors:?}"
        );
    }

    #[test]
    fn rejects_additional_root_property() {
        let document = json!({
            "formatVersion": "1.0.0",
            "scene": { "id": "s", "sourcePointCloud": { "relativePath": "s.pcd" } },
            "objects": [],
            "unexpected": true
        });
        let errors = invalid_errors(&document);
        assert!(
            errors.iter().any(|error| error.contains("unexpected")),
            "ошибки должны упоминать лишнее свойство: {errors:?}"
        );
    }

    #[test]
    fn rejects_shape_without_cuboid() {
        let document = json!({
            "formatVersion": "1.0.0",
            "scene": { "id": "s", "sourcePointCloud": { "relativePath": "s.pcd" } },
            "objects": [
                {
                    "id": "obj-1",
                    "class": { "label": "Объект" },
                    "shape": { "type": "cuboid" }
                }
            ]
        });
        let errors = invalid_errors(&document);
        assert!(
            errors.iter().any(|error| error.contains("/objects/0/shape")),
            "ошибки должны содержать путь /objects/0/shape: {errors:?}"
        );
    }

    #[test]
    fn rejects_unknown_rotation_type() {
        let document = json!({
            "formatVersion": "1.0.0",
            "scene": { "id": "s", "sourcePointCloud": { "relativePath": "s.pcd" } },
            "objects": [
                {
                    "id": "obj-1",
                    "class": { "label": "Объект" },
                    "shape": {
                        "type": "cuboid",
                        "cuboid": {
                            "center": { "x": 0.0, "y": 0.0, "z": 0.0 },
                            "size": { "x": 1.0, "y": 1.0, "z": 1.0 },
                            "rotation": { "type": "matrix" }
                        }
                    }
                }
            ]
        });
        let errors = invalid_errors(&document);
        assert!(
            !errors.is_empty(),
            "rotation.type вне enum обязан отклоняться"
        );
    }

    #[test]
    fn rejects_empty_scene_id() {
        let document = json!({
            "formatVersion": "1.0.0",
            "scene": { "id": "", "sourcePointCloud": { "relativePath": "s.pcd" } },
            "objects": []
        });
        let errors = invalid_errors(&document);
        assert!(
            errors.iter().any(|error| error.contains("/scene/id")),
            "ошибки должны содержать путь /scene/id: {errors:?}"
        );
    }

    #[test]
    fn message_uses_russian_pluralization_and_error_limit() {
        let many: Vec<String> = (1..=12).map(|i| format!("/p{i} — err {i}")).collect();
        let message = format_validation_error_message(&many);
        assert!(
            message.starts_with("Документ не соответствует схеме аннотаций v1 (12 ошибок)"),
            "{message}"
        );
        assert!(message.contains("\n• /p10 — err 10"), "{message}");
        assert!(!message.contains("/p11"), "{message}");
        assert!(message.contains("\n• … и ещё 2 ошибки"), "{message}");

        let single = format_validation_error_message(&["/ — err".to_string()]);
        assert!(
            single.starts_with("Документ не соответствует схеме аннотаций v1 (1 ошибка)"),
            "{single}"
        );
    }
}
```

- [ ] **Step 4: проверки (отдельными командами)**

Run: `cargo fmt --all`
Run: `cargo fmt --all --check`
Run: `cargo clippy --workspace --all-targets -- -D warnings`
Run: `cargo test -p pca-api --lib validation`
Expected: 8 unit-тестов validation зелёные.

- [ ] **Step 5: коммит**

```bash
git add packages/api/Cargo.toml Cargo.lock packages/api/src/application/mod.rs packages/api/src/application/validation.rs
git commit -m "#44 Add annotation document validation module (jsonschema)"
```

---

### Task 2 (backend): 422 в `save_annotations` + integration-тесты

**Files:**
- Modify: `packages/api/src/api/errors.rs`
- Modify: `packages/api/src/api/handlers/annotations.rs`
- Modify: `packages/api/tests/annotations_api.rs`

**Interfaces:**
- Consumes: Task 1 (`ValidationFailure`, `validate_annotation_document`, `format_validation_error_message`).
- Produces: `ApiError::UnprocessableEntity(String)` → HTTP 422 `{ "error": "<сообщение>" }`.

- [ ] **Step 1: `errors.rs` — новый вариант**

В enum после `NotFound(String)`:

```rust
    UnprocessableEntity(String),
```

В `into_response` после `Self::NotFound`:

```rust
            Self::UnprocessableEntity(message) => (StatusCode::UNPROCESSABLE_ENTITY, message),
```

- [ ] **Step 2: `handlers/annotations.rs` — вызов валидации**

Полный файл после правки:

```rust
use axum::{
    Json,
    extract::rejection::JsonRejection,
    extract::{Path, State},
};
use serde_json::Value;
use tracing::error;

use crate::application::validation::{
    ValidationFailure, format_validation_error_message, validate_annotation_document,
};
use crate::{AppState, api::errors::ApiError};

pub async fn save_annotations(
    State(state): State<AppState>,
    document: Result<Json<Value>, JsonRejection>,
) -> Result<Json<Value>, ApiError> {
    let Json(document) = document.map_err(ApiError::from)?;

    match validate_annotation_document(&document) {
        Ok(()) => {}
        Err(ValidationFailure::Invalid(errors)) => {
            return Err(ApiError::UnprocessableEntity(format_validation_error_message(
                &errors,
            )));
        }
        Err(ValidationFailure::SchemaBroken(reason)) => {
            error!(error = %reason, "Встроенная схема аннотаций v1 недоступна");
            return Err(ApiError::Internal);
        }
    }

    let saved = state.repo.save(&document).await?;

    Ok(Json(saved))
}

pub async fn get_annotations(
    State(state): State<AppState>,
    Path(scene_id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let loaded = state.repo.load(&scene_id).await?;

    Ok(Json(loaded))
}
```

- [ ] **Step 3: починка существующего теста `post_without_relative_path_returns_bad_request`**

Текущий payload (`sourcePointCloud: { "format": "pcd" }`) невалиден по схеме и теперь даст 422 раньше 400. Заменить payload на схемно-валидную ветку `uri` (проходит схему, падает на `MissingSceneId`):

```rust
    // Ветка uri схемно-валидна: документ проходит валидацию и падает на извлечении scene_id.
    let payload = json!({
        "formatVersion": "1.0.0",
        "scene": {
            "id": "broken",
            "sourcePointCloud": { "uri": "s3://bucket/scene-a.pcd", "format": "pcd" }
        },
        "objects": []
    });
```

Остальное в тесте без изменений (ожидание 400 и сообщения `Отсутствует scene.sourcePointCloud.relativePath`).

- [ ] **Step 4: новые integration-тесты в конец `tests/annotations_api.rs`**

Путь include: тест лежит в `packages/api/tests/`, до корня — три `..`.

```rust
#[tokio::test]
async fn post_schema_invalid_document_returns_unprocessable_entity() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;

    // shape без обязательного cuboid — JSON валиден, схема нарушена.
    let payload = json!({
        "formatVersion": "1.0.0",
        "scene": {
            "id": "scene-a.pcd",
            "sourcePointCloud": { "relativePath": "scene-a.pcd", "format": "pcd" }
        },
        "objects": [
            { "id": "obj-1", "class": { "label": "Объект" }, "shape": { "type": "cuboid" } }
        ]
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

    let status = response.status();
    let body = response_body_text(response).await;

    assert_eq!(
        status,
        StatusCode::UNPROCESSABLE_ENTITY,
        "expected schema-invalid document to return 422, got {status} with body: {body}"
    );

    let parsed: Value = serde_json::from_str(&body).expect("error payload is JSON");
    let message = parsed["error"].as_str().expect("error message is string");
    assert!(
        message.starts_with("Документ не соответствует схеме аннотаций v1 ("),
        "русский заголовок со счётчиком: {message}"
    );
    assert!(
        message.contains("/objects/0/shape"),
        "перечень содержит путь нарушения: {message}"
    );
    assert!(
        message.contains("cuboid"),
        "перечень содержит причину: {message}"
    );
}

#[tokio::test]
async fn post_example_annotation_document_roundtrips() {
    let dir = tempdir().expect("tempdir");
    let app = test_app(&dir).await;

    let payload: Value =
        serde_json::from_str(include_str!("../../../examples/annotation-v1.json"))
            .expect("example doc parses");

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

    let post_status = post_response.status();
    let post_body = response_body_text(post_response).await;
    assert_eq!(
        post_status,
        StatusCode::OK,
        "example document must pass schema validation, got {post_status} with body: {post_body}"
    );

    let get_response = app
        .oneshot(
            Request::get("/api/annotations/datasets/demo-001/scan.ply")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");

    let get_status = get_response.status();
    let get_body = response_body_text(get_response).await;
    assert_eq!(
        get_status,
        StatusCode::OK,
        "expected GET to succeed after POST, got {get_status} with body: {get_body}"
    );
    assert_json_body(
        &get_body,
        &payload,
        "GET should return the stored example document",
    );
}
```

Примечание: `scene_id` в URL — `datasets/demo-001/scan.ply` (relativePath из example-файла, слэши — часть сегмента пути; axum 0.8 matcing `{scene_id}` не захватит слэши! Проверить при прогоне: если 404/405 — заменить GET на `Request::get("/api/annotations/datasets%2Fdemo-001%2Fscan.ply")` не поможет (axum декодирует %2F обратно в слэш до match). Тогда упростить тест: пропустить GET, оставить проверку 200 на POST — см. Step 5.)

- [ ] **Step 5: прогон и возможная корректировка GET в roundtrip-тесте**

Run: `cargo test -p pca-api --test annotations_api`
Если `post_example_annotation_document_roundtrips` падает на GET (маршрут `{scene_id}` не матчит слэши) — убрать GET-часть теста и оставить проверку, что POST example-документа возвращает 200 с телом, равным payload (assert_json_body). Зафиксировать отклонение в коммит-месседже.

- [ ] **Step 6: проверки (отдельными командами)**

Run: `cargo fmt --all`
Run: `cargo fmt --all --check`
Run: `cargo clippy --workspace --all-targets -- -D warnings`
Run: `cargo test --workspace`
Expected: все зелёные (13+8 unit api, integration annotations_api/scenes_api/import_storage, wasm).

- [ ] **Step 7: коммит**

```bash
git add packages/api/src/api/errors.rs packages/api/src/api/handlers/annotations.rs packages/api/tests/annotations_api.rs
git commit -m "#44 Reject schema-invalid annotation documents with 422"
```

---

### Task 3: документация, полные проверки, PR

**Files:**
- Modify: `packages/api/AGENTS.md`
- Modify: `AGENTS.md`

- [ ] **Step 1: `packages/api/AGENTS.md`** — описание POST дополнить 422:

```markdown
- `POST /api/annotations` — сохранить документ (scene_id из `scene.sourcePointCloud.relativePath`;
  upsert сцены + документа в одной транзакции, инкремент `revision`; документ валидируется по
  схеме v1 — невалидный отклоняется 422 с перечнем нарушений, модуль `application/validation.rs`)
```

- [ ] **Step 2: корневой `AGENTS.md`**

В таблице M6 заменить строку на:

```markdown
| [M6](https://github.com/radik-dav/point-cloud-app/milestone/6) | Сцены и хранение: SQLite (сделано: #42), реестр сцен (сделано: #43), валидация документов (сделано: #44), ревизии |
```

Из списка «Не реализовано сейчас» убрать «валидация документов на backend (#44), » — строка становится:

```markdown
Не реализовано сейчас: история ревизий (#45), HuggingFace-импорт, прочие типы
аннотаций (кроме cuboid), multi-user, review workflow, Potree/LOD, CQRS.
```

- [ ] **Step 3: полные проверки из корня (отдельными командами)**

Run: `corepack pnpm agent:check`
Run: `corepack pnpm -F web test:e2e`
Expected: зелёные, e2e без изменений (поведение UI не менялось).

- [ ] **Step 4: коммит, push, PR**

```bash
git add packages/api/AGENTS.md AGENTS.md docs/superpowers/plans/2026-10-14-backend-schema-validation.md
git commit -m "#44 Refresh docs for backend schema validation"
git push -u origin 44-backend-schema-validation
```

PR: `gh pr create --title "#44 Validate annotation documents against schema v1" --body-file <tmp>` с «Closes #44», чек-листом по шаблону `.github/PULL_REQUEST_TEMPLATE.md` и разделом «Как проверять» (agent:check, e2e, curl-пример 422). Дождаться CI (`gh pr checks --watch`). Мерж — только по команде пользователя.

---

## Self-review плана (проведён автором)

- **Spec coverage:** модуль валидации (Task 1), 422 в handler (Task 2), формат сообщения со склонением и лимитом (Task 1 `format_validation_error_message` + тест), пример `examples/annotation-v1.json` принимается (unit + integration), тесты на оба случая (Tasks 1–2), docs (Task 3), переиспользуемость под M8 (модуль в application, не в handler). Не-цели не реализуются.
- **Найдено при написании плана:** существующий тест `post_without_relative_path_returns_bad_request` использовал схемно-невалидный payload и сломался бы на 422 — заменён на uri-ветку (Task 2 Step 3). Пути `include_str!` пересчитаны: из `src/application/` до корня 4 уровня, из `tests/` — 3.
- **Риск в Task 2:** GET со слэшами в scene_id (`datasets/demo-001/scan.ply`) может не сматчиться в axum — зафиксирован запасной вариант (Step 5).
- **Type consistency:** `ValidationFailure::Invalid(Vec<String>)` / `SchemaBroken(String)`, `validate_annotation_document(&Value) -> Result<(), ValidationFailure>`, `format_validation_error_message(&[String]) -> String` — одинаковы в Task 1 (определение) и Task 2 (использование).
