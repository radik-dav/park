# PostgreSQL Core Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Добавить production-capable PostgreSQL backend для существующих auth, classes, scenes, annotations, revisions, review и HuggingFace workflows без изменения HTTP API и без переноса существующих SQLite-данных в этом этапе.

**Architecture:** `PostgresAnnotationRepository` реализует существующие `AnnotationRepository` и `AuthRepository` отдельно от SQLite, без `AnyPool`. `build_app` выбирает backend по `DATABASE_URL`; PostgreSQL API никогда не применяет миграции при старте. Схему создаёт отдельный `postgres-migrate`, а одноразовый fresh-install seed выполняет `postgres-seed-defaults` с durable marker. Существующие HTTP integration tests получают backend-neutral test factory и прогоняются на SQLite и PostgreSQL.

**Tech Stack:** Rust 2024, SQLx 0.9.1 (`postgres`, `runtime-tokio`, `tls-rustls-ring-webpki`, `chrono`, `migrate`), PostgreSQL 17, Axum 0.8, Docker Compose, GitHub Actions services.

## Global Constraints

- Issue #156, ветка `156-postgresql-core`; коммиты на английском в формате `#156 <что сделано>`.
- Спецификация: `docs/superpowers/specs/2026-12-04-postgresql-command-production-design.md`, этап A из §10.
- PostgreSQL реализуется отдельно от SQLite, без `AnyPool` и усреднения диалектов.
- Runtime SQLx queries; не добавлять `query!`-макросы и `.sqlx/`.
- Текущий HTTP contract не меняется: expected revision/ETag, assignments, search, assets и outbox не входят в этап A.
- JSON v1/v2 остаётся каноническим документом; PostgreSQL использует `jsonb`, а API boundary продолжает существующую валидацию.
- PostgreSQL timestamps — `TIMESTAMPTZ`; flags — `BOOLEAN`; public IDs — `BIGINT` identity.
- API replicas не применяют schema migrations и не выполняют fresh-install class seed.
- Существующий SQLite startup, `compose.yaml` и `import-storage` сохраняются. SQLite→PostgreSQL migrator и rollback относятся к этапу B.
- Не добавлять OpenSearch, ClickHouse, S3, testcontainers или новые роли.
- В production Rust нет `unwrap()`/`expect()`; тестовые модули явно разрешают их через `#![allow(clippy::unwrap_used, clippy::expect_used)]`.
- Пользовательские ошибки остаются на русском; перед PR обязателен зелёный `corepack pnpm agent:check` плюс PostgreSQL test run.

---

### Task 1: PostgreSQL schema и отдельный schema-init

**Files:**
- Create: `packages/api/migrations-postgres/0001_initial.sql`
- Create: `packages/api/src/infrastructure/postgres/mod.rs`
- Create: `packages/api/src/infrastructure/postgres/migrations.rs`
- Create: `packages/api/src/bin/postgres-migrate.rs`
- Create: `packages/api/tests/common/postgres.rs`
- Create: `packages/api/tests/postgres_schema.rs`
- Modify: `packages/api/tests/common/mod.rs`
- Modify: `packages/api/src/infrastructure/mod.rs`
- Modify: `packages/api/src/application/repository.rs`
- Modify: `packages/api/Cargo.toml`
- Modify: `Cargo.lock`

**Interfaces:**
- Produces: `postgres::migrations::migrate(pool: &PgPool) -> Result<(), RepositoryError>`.
- Produces: `PostgresAnnotationRepository::connect(database_url: &str, revision_limit: u32) -> Result<Self, RepositoryError>` без schema side effects.
- Produces: `PostgresAnnotationRepository::from_pool(pool: PgPool, revision_limit: u32) -> Result<Self, RepositoryError>` для изолированных integration tests.
- Produces: `Clone` для `PostgresAnnotationRepository`, чтобы concurrent tests могли создавать handles к одному pool.
- Produces: `RepositoryError::SchemaNotInitialized` с русской инструкцией запустить `postgres-migrate`.
- Produces: `RepositoryError::UnsupportedDatabaseUrl` с точным сообщением «Неподдерживаемый DATABASE_URL: ожидается sqlite:, postgres:// или postgresql://»; сам URL не включается в ошибку, чтобы не раскрывать credentials.
- Produces: `common::postgres::TestPostgres::{create_without_migrations, create_migrated}` для DB-gated tests.
- Consumes: существующие `RepositoryError`, `AuthError`, `SceneSummary`, `ReviewEvent` без изменения их публичных полей.

- [ ] **Step 1: Добавить PostgreSQL test helper и failing schema tests**

В `Cargo.toml` заранее добавить `[features] default = []`, `postgres-tests = []` и `[[test]] name/path/required-features` для `postgres_schema`, чтобы red-run дошёл до компиляции теста, а не остановился на неизвестном feature.

Создать `tests/common/postgres.rs` и подключить его через `pub mod postgres;` в `tests/common/mod.rs`. Helper обязан читать `PCA_TEST_POSTGRES_URL` (при включённом `postgres-tests` отсутствие переменной — понятная ошибка, а не silent skip), создавать уникальную PostgreSQL-схему `pca_test_<uuid>` через administrative pool и возвращать `PgPool`, у которого каждое соединение получает `search_path` только на эту схему через `PgConnectOptions::options([("search_path", schema)])`. `create_without_migrations` создаёт пустую PostgreSQL-схему без таблиц приложения; `create_migrated` дополнительно вызывает `postgres::migrations::migrate`. Оба helpers и тестовый модуль явно разрешают `unwrap`/`expect` согласно workspace lint policy.

В `postgres_schema.rs` добавить `#![allow(clippy::unwrap_used, clippy::expect_used)]`, `mod common;`, импорты `pca_api::application::repository::RepositoryError`, `pca_api::infrastructure::postgres::{self, PostgresAnnotationRepository}` и `sqlx` types, необходимые helper. PostgreSQL test target подключается только с feature `postgres-tests`; `PCA_TEST_POSTGRES_URL` обязателен.

```rust
#[tokio::test]
async fn migrate_creates_schema_without_default_classes() {
    let database = common::postgres::TestPostgres::create_without_migrations().await;
    postgres::migrations::migrate(&database.pool).await.expect("migrate");

    let classes: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM class_definitions")
        .fetch_one(&database.pool).await.expect("count classes");
    assert_eq!(classes, 0, "schema-only init не выполняет fresh-install seed");

    postgres::migrations::migrate(&database.pool).await.expect("idempotent migrate");
}

#[tokio::test]
async fn repository_connect_does_not_create_schema() {
    let database = common::postgres::TestPostgres::create_without_migrations().await;
    let error = PostgresAnnotationRepository::from_pool(database.pool.clone(), 50)
        .await.expect_err("schema must be absent");
    assert!(matches!(error, RepositoryError::SchemaNotInitialized));

    let scenes: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM pg_tables WHERE schemaname = current_schema() AND tablename = 'scenes'"
    ).fetch_one(&database.pool).await.expect("inspect schema");
    assert_eq!(scenes, 0);
}
```

- [ ] **Step 2: Запустить тесты и подтвердить красный результат**

Run:

```bash
PCA_TEST_POSTGRES_URL=postgres://park:park@localhost:5432/park_test cargo test -p pca-api --features postgres-tests --test postgres_schema
```

Expected: compilation FAIL, потому что `infrastructure::postgres`, `postgres::migrations` и repository constructors ещё не существуют; сам `TestPostgres` уже создан на Step 1.

- [ ] **Step 3: Добавить PostgreSQL dependency**

Feature и test target уже объявлены на Step 1. Теперь добавить `postgres` к основному SQLx dependency:

```toml
[dependencies]
sqlx = { version = "0.9.1", features = ["runtime-tokio", "tls-rustls-ring-webpki", "sqlite", "postgres", "migrate", "chrono"] }
```

Не добавлять SQLx `Any`. Обновить lockfile только через Cargo resolution.

- [ ] **Step 4: Создать полную исходную PostgreSQL schema**

`0001_initial.sql` создаёт таблицы в порядке `users`, `class_definitions`, `app_seed_history`, `scenes`, `annotation_documents`, `annotation_revisions`, `sessions`, `scene_review_events`:

```sql
CREATE TABLE users (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT,
    external_subject TEXT UNIQUE,
    role TEXT NOT NULL CHECK (role IN ('owner', 'annotator')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE class_definitions (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE app_seed_history (
    seed_name TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE scenes (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    scene_key TEXT NOT NULL UNIQUE,
    file_name TEXT NOT NULL,
    format TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'point_cloud' CHECK (kind IN ('point_cloud', 'image')),
    format_version TEXT,
    source TEXT NOT NULL DEFAULT 'local-file',
    cloud_path TEXT,
    hf_revision TEXT,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'in_review', 'approved')),
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE annotation_documents (
    scene_id BIGINT PRIMARY KEY REFERENCES scenes(id) ON DELETE CASCADE,
    document JSONB NOT NULL,
    revision BIGINT NOT NULL DEFAULT 1 CHECK (revision >= 1),
    object_count BIGINT NOT NULL DEFAULT 0 CHECK (object_count >= 0),
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE annotation_revisions (
    scene_id BIGINT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
    revision BIGINT NOT NULL CHECK (revision >= 1),
    document JSONB NOT NULL,
    object_count BIGINT NOT NULL CHECK (object_count >= 0),
    created_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (scene_id, revision)
);

CREATE TABLE sessions (
    token_sha256 TEXT PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX sessions_user_id_idx ON sessions(user_id);

CREATE TABLE scene_review_events (
    id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
    scene_id BIGINT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
    from_status TEXT CHECK (from_status IN ('draft', 'in_review', 'approved')),
    to_status TEXT NOT NULL CHECK (to_status IN ('draft', 'in_review', 'approved')),
    actor_id BIGINT REFERENCES users(id),
    comment TEXT,
    auto BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX idx_scene_review_events_scene ON scene_review_events(scene_id, id DESC);
CREATE INDEX idx_scenes_updated_at ON scenes(updated_at DESC, id DESC);
```

В этой migration не должно быть `INSERT` в `class_definitions` или `users`.

- [ ] **Step 5: Реализовать migration entry point и connect preflight**

```rust
pub async fn migrate(pool: &PgPool) -> Result<(), RepositoryError> {
    sqlx::migrate!("./migrations-postgres").run(pool).await?;
    Ok(())
}
```

`PostgresAnnotationRepository` хранит `pool: PgPool` и `revision_limit: u32`. Оба constructors вызывают:

```rust
async fn ensure_schema(pool: &PgPool) -> Result<(), RepositoryError> {
    let scenes: Option<String> = sqlx::query_scalar("SELECT to_regclass('scenes')::text")
        .fetch_one(pool).await?;
    if scenes.is_none() {
        return Err(RepositoryError::SchemaNotInitialized);
    }
    Ok(())
}
```

`connect` использует `PgPoolOptions::new().max_connections(5).connect(database_url)` и не вызывает `migrate`. CLI читает обязательный `DATABASE_URL`, принимает только `postgres://`/`postgresql://`, для другого prefix возвращает `RepositoryError::UnsupportedDatabaseUrl` и вызывает `migrate` только после успешного подключения.

- [ ] **Step 6: Прогнать schema tests**

Run: команда из Step 2.
Expected: 2 PASS; SQLite test suite не затронут.

- [ ] **Step 7: Commit**

```bash
git add packages/api Cargo.toml Cargo.lock
git commit -m "#156 Add PostgreSQL schema initialization"
```

### Task 2: Одноразовый fresh-install seed

**Files:**
- Create: `packages/api/src/bin/postgres-seed-defaults.rs`
- Modify: `packages/api/src/infrastructure/postgres/migrations.rs`
- Modify: `packages/api/tests/postgres_schema.rs`

**Interfaces:**
- Produces: `seed_default_classes(pool: &PgPool) -> Result<(), RepositoryError>`.
- Consumes: `app_seed_history` и `class_definitions` из Task 1.

- [ ] **Step 1: Написать failing seed tests**

```rust
#[tokio::test]
async fn default_class_seed_runs_once_and_does_not_resurrect_deleted_classes() {
    let database = common::postgres::TestPostgres::create_migrated().await;
    seed_default_classes(&database.pool).await.expect("first seed");
    sqlx::query("DELETE FROM class_definitions WHERE id = 'car'")
        .execute(&database.pool).await.expect("delete car");
    seed_default_classes(&database.pool).await.expect("second seed");

    let car: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM class_definitions WHERE id = 'car'")
        .fetch_one(&database.pool).await.expect("count car");
    let total: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM class_definitions")
        .fetch_one(&database.pool).await.expect("count all");
    assert_eq!(car, 0);
    assert_eq!(total, 5);
}
```

- [ ] **Step 2: Подтвердить FAIL**

Run: `PCA_TEST_POSTGRES_URL=postgres://park:park@localhost:5432/park_test cargo test -p pca-api --features postgres-tests --test postgres_schema default_class_seed`.
Expected: FAIL, функция seed отсутствует.

- [ ] **Step 3: Реализовать атомарный seed**

В одной transaction сначала вставить marker `default_classes_v1` через `INSERT … ON CONFLICT DO NOTHING RETURNING seed_name`. Если marker уже существует, откатить пустую transaction и вернуть `Ok(())`. Если marker вставлен, выполнить:

```sql
INSERT INTO class_definitions (id, label, color) VALUES
    ('car', 'Автомобиль', '#3b82f6'),
    ('pedestrian', 'Пешеход', '#ef4444'),
    ('cyclist', 'Велосипедист', '#f59e0b'),
    ('truck', 'Грузовик', '#8b5cf6'),
    ('van', 'Фургон', '#10b981'),
    ('misc', 'Прочее', '#6b7280')
ON CONFLICT DO NOTHING;
```

Затем commit. CLI использует тот же обязательный `DATABASE_URL`, но не вызывается из `build_app` или `PostgresAnnotationRepository::connect`.

- [ ] **Step 4: Прогнать все schema tests**

Expected: 3 PASS, включая повторный seed без воскрешения `car`.

- [ ] **Step 5: Commit**

```bash
git add packages/api/src/bin/postgres-seed-defaults.rs packages/api/src/infrastructure/postgres/migrations.rs packages/api/tests/postgres_schema.rs && git commit -m "#156 Add one-time PostgreSQL default seed"
```

### Task 3: PostgreSQL auth и sessions

**Files:**
- Create: `packages/api/tests/postgres_repository.rs`
- Modify: `packages/api/src/infrastructure/postgres/mod.rs`
- Modify: `packages/api/Cargo.toml`

**Interfaces:**
- Consumes: все методы `AuthRepository` без изменения сигнатур.
- Consumes: `common::postgres::TestPostgres` из Task 1.
- Produces: полная `impl AuthRepository for PostgresAnnotationRepository`.

- [ ] **Step 1: Добавить failing auth contract tests**

В новом `postgres_repository.rs` добавить `#![allow(clippy::unwrap_used, clippy::expect_used)]`, `mod common;` и явные imports repository traits/types. Test target получает `required-features = ["postgres-tests"]` и покрывает:

```rust
#[tokio::test]
async fn users_and_sessions_follow_existing_contract() {
    let database = common::postgres::TestPostgres::create_migrated().await;
    let repo = PostgresAnnotationRepository::from_pool(database.pool, 50).await.expect("repo");
    let owner = repo.create_user("owner", Some("phc"), Role::Owner).await.expect("owner");
    assert_eq!(repo.count_users().await.expect("count"), 1);
    assert!(matches!(
        repo.create_user("owner", None, Role::Annotator).await.expect_err("duplicate"),
        AuthError::UserConflict
    ));

    repo.insert_session("live", owner.id, "2999-01-01T00:00:00+00:00").await.expect("live");
    repo.insert_session("expired", owner.id, "2000-01-01T00:00:00+00:00").await.expect("expired");
    assert_eq!(repo.find_session("live").await.expect("find").map(|u| u.id), Some(owner.id));
    assert!(repo.find_session("expired").await.expect("expired lookup").is_none());
    repo.delete_session("live").await.expect("logout");
    assert!(repo.find_session("live").await.expect("deleted lookup").is_none());
}
```

Дополнительные cases в том же test file: external user с `password_hash = NULL`, `list_users` по username ASC, session cascade после прямого `DELETE FROM users`.

- [ ] **Step 2: Подтвердить FAIL**

Run: `PCA_TEST_POSTGRES_URL=postgres://park:park@localhost:5432/park_test cargo test -p pca-api --features postgres-tests --test postgres_repository`.
Expected: FAIL, `AuthRepository` не реализован.

- [ ] **Step 3: Реализовать auth SQL**

Использовать positional `$1…$n`, `BIGINT` IDs и `RETURNING id`:

```sql
INSERT INTO users (username, password_hash, role)
VALUES ($1, $2, $3)
RETURNING id;
```

Unique violation маппится в `AuthError::UserConflict`, как в SQLite. Session insert принимает существующий `expires_at: &str` через `$3::TIMESTAMPTZ`; lookup использует `s.expires_at > now()`. Row mapping деградирует неизвестную роль к `Role::Annotator`, сохраняя текущее поведение. Все остальные методы используют точные SQL equivalents `SELECT COUNT(*)`, `SELECT id, username, password_hash, role`, `DELETE FROM sessions`, `SELECT id, username, role … ORDER BY username ASC`.

- [ ] **Step 4: Прогнать auth tests**

Expected: все auth/session cases PASS; SQLx не требует живой БД на этапе компиляции.

- [ ] **Step 5: Commit**

```bash
git add packages/api/tests/postgres_repository.rs packages/api/src/infrastructure/postgres/mod.rs packages/api/Cargo.toml Cargo.lock && git commit -m "#156 Implement PostgreSQL auth repository"
```

### Task 4: Documents, revisions и transactional save

**Files:**
- Modify: `packages/api/src/infrastructure/postgres/mod.rs`
- Modify: `packages/api/tests/postgres_repository.rs`

**Interfaces:**
- Produces: `save`, `load`, `list_revisions`, `load_revision` из `AnnotationRepository`.
- Consumes: `extract_scene_meta`, `SceneMeta.kind`, `revision_limit`, `SceneStatus` без изменения HTTP DTO.

- [ ] **Step 1: Добавить failing v1/v2/revision tests**

Fixtures должны включать point-cloud v1, image v2 с rect/polygon/polyline/point/tags, semantic JSON equality после `jsonb`, revision DESC, exact revision load, `MissingSceneId`, `NotFound`, `RevisionNotFound`, pruning `limit = 2` и unlimited `limit = 0`.

Concurrency test создаёт 20 одновременных saves одной новой сцены через разные repository handles к одному pool:

```rust
let mut tasks = tokio::task::JoinSet::new();
for _ in 0..20 {
    let repository = repo.clone();
    let document = sample_document("concurrent.pcd");
    tasks.spawn(async move { repository.save(&document, None).await });
}
while let Some(result) = tasks.join_next().await {
    result.expect("join").expect("save");
}
let revisions = repo.list_revisions("concurrent.pcd").await.expect("revisions");
assert_eq!(revisions[0].revision, 20);
assert_eq!(revisions.len(), 20);
```

- [ ] **Step 2: Подтвердить FAIL**

Run: `PCA_TEST_POSTGRES_URL=postgres://park:park@localhost:5432/park_test cargo test -p pca-api --features postgres-tests --test postgres_repository`.
Expected: FAIL, методы annotation repository отсутствуют.

- [ ] **Step 3: Реализовать короткую save transaction**

Алгоритм:

1. `extract_scene_meta` и `object_count` вычислить до transaction.
2. `Utc::now()` bind как `DateTime<Utc>`, документ bind как `serde_json::Value`.
3. `INSERT INTO scenes … ON CONFLICT(scene_key) DO UPDATE` обновляет `file_name`, `format`, `kind`, `format_version`, `updated_at`, но не `created_at/source/cloud_path/hf_revision/status`.
4. `SELECT id, status FROM scenes WHERE scene_key = $1 FOR UPDATE` сериализует saves одной сцены.
5. `INSERT INTO annotation_documents … ON CONFLICT(scene_id) DO UPDATE SET revision = annotation_documents.revision + 1 … RETURNING revision`.
6. Вставить полный `annotation_revisions` row с полученным номером.
7. При `revision_limit > 0` удалить `revision <= current_revision - limit`.
8. Для не-draft статуса обновить сцену в `draft` и добавить `scene_review_events` с `auto = true`, прежним `from_status`, actor_id и текущим timestamp.
9. Commit; вернуть `document.clone()`.

`load` и `load_revision` читают `JSONB` напрямую как `Value`, без текстового round-trip. `list_revisions` сначала проверяет scene existence, затем возвращает `revision/object_count/created_at DESC`, преобразуя timestamp через `to_rfc3339()`.

- [ ] **Step 4: Прогнать document/revision tests**

Expected: v1/v2 round-trip, retention, review auto-reset и 20-way concurrency PASS; каждый save создаёт ровно одну ревизию.

- [ ] **Step 5: Commit**

```bash
git add packages/api/src/infrastructure/postgres/mod.rs packages/api/tests/postgres_repository.rs && git commit -m "#156 Implement PostgreSQL annotation revisions"
```

### Task 5: Scene registry, classes и review

**Files:**
- Modify: `packages/api/src/infrastructure/postgres/mod.rs`
- Modify: `packages/api/tests/postgres_repository.rs`

**Interfaces:**
- Produces: оставшиеся методы `AnnotationRepository`: scene registry/HF/delete, class CRUD, review transitions/history.
- Consumes: `SceneKind::{PointCloud, Image}`, `SceneStatus::can_transition`, существующие conflict/not-found variants.

- [ ] **Step 1: Добавить failing registry/class/review cases**

Добавить отдельные тесты:

- `list_scenes` и `find_scene_by_key` возвращают persisted `kind`, не читая `d.document` в SELECT; image v2 возвращает `SceneKind::Image`, HF scene без документа — `PointCloud`.
- `save_scene_cloud` делает upsert по `scene_key`, сохраняет `source = 'huggingface'`, `cloud_path`, `hf_revision`; local scene возвращает `source = 'local-file'` и `None` path.
- `delete_scene` возвращает прежний cloud path, удаляет scene/document/revisions/review events cascade; unknown ID — `NotFound`.
- Class CRUD: label ASC, duplicate id/label → `ClassConflict`, missing update/delete → `ClassNotFound`, удаление class не меняет documents.
- Review: `SELECT status … FOR UPDATE`, запрещённый transition не меняет status/events, event `auto = false`, actor join, events `id DESC`, save не-draft сцены создаёт auto event; `approve → save` оставляет итоговый `draft`.

- [ ] **Step 2: Подтвердить FAIL**

Run: `PCA_TEST_POSTGRES_URL=postgres://park:park@localhost:5432/park_test cargo test -p pca-api --features postgres-tests --test postgres_repository`.
Expected: FAIL до завершения trait implementation.

- [ ] **Step 3: Реализовать scene/class/review SQL**

`delete_scene` выполняется одним statement с атомарным возвратом пути; FK cascade удаляет зависимые rows:

```sql
DELETE FROM scenes WHERE id = $1 RETURNING cloud_path;
```

Review transition использует transaction и blocking read:

```sql
SELECT status FROM scenes WHERE id = $1 FOR UPDATE;
UPDATE scenes SET status = $2 WHERE id = $1;
INSERT INTO scene_review_events
    (scene_id, from_status, to_status, actor_id, comment, auto, created_at)
VALUES ($1, $2, $3, $4, $5, false, $6)
RETURNING id;
```

После проверки `SceneStatus::can_transition`; mismatch графа откатывает transaction. `list_scenes` выбирает `s.kind` и не материализует JSON. Классовые unique violations используют общий `class_write_error` equivalent для PostgreSQL.

- [ ] **Step 4: Прогнать весь repository contract**

Expected: все PostgreSQL repository tests PASS; `cargo test -p pca-api --lib` остаётся зелёным.

- [ ] **Step 5: Commit**

```bash
git add packages/api/src/infrastructure/postgres/mod.rs packages/api/tests/postgres_repository.rs && git commit -m "#156 Complete PostgreSQL repository contracts"
```

### Task 6: Composition root и backend-neutral HTTP tests

**Files:**
- Modify: `packages/api/src/lib.rs`
- Modify: `packages/api/tests/common/mod.rs`
- Modify: `packages/api/tests/common/postgres.rs`
- Modify: `packages/api/tests/postgres_repository.rs`
- Modify: `packages/api/tests/revisions_api.rs`
- Modify: `packages/api/tests/annotations_api.rs`
- Modify: `packages/api/tests/huggingface_api.rs`

**Interfaces:**
- Produces: `build_app_with_repositories(repo: Arc<dyn AnnotationRepository>, auth: Arc<dyn AuthRepository>, storage_path: &Path, hf_token: Option<String>, owner_bootstrap: Option<OwnerBootstrap>, max_cloud_file_size_bytes: Option<u64>, security: SecurityConfig) -> Result<Router, RepositoryError>`.
- Consumes: `PostgresAnnotationRepository::connect/from_pool`, прежний `SqliteAnnotationRepository::connect` и `RepositoryError::UnsupportedDatabaseUrl` из Task 1.
- Produces: async `common::test_repositories(dir: &TempDir, revision_limit: u32) -> (Arc<dyn AnnotationRepository>, Arc<dyn AuthRepository>)`.
- `build_app` сохраняет сигнатуру и выбирает `postgres://`/`postgresql://` либо `sqlite:`; другой prefix возвращает `RepositoryError::UnsupportedDatabaseUrl`.

- [ ] **Step 1: Сделать failing backend-selection tests**

В `postgres_repository.rs` запустить два `PostgresAnnotationRepository::connect` одновременно через `tokio::join!` к уже migrated schema и проверить, что оба успешны и `_sqlx_migrations` не изменилась. Затем проверить, что `build_app` с PostgreSQL URL отвечает на login/me без SQLite-файла. Для этого `TestPostgres` дополнительно exposes `connection_url`: исходный `PCA_TEST_POSTGRES_URL` с URL-encoded startup option `options=-csearch_path=<schema>` (с корректным выбором `?`/`&`), чтобы production `connect/build_app` попадали в ту же изолированную схему. Дополнительно проверить, что отсутствие schema возвращает `SchemaNotInitialized`, а не создаёт таблицы.

Отдельный non-DB unit test в `lib.rs` вызывает `build_app` с `mysql://…` и проверяет точный `RepositoryError::UnsupportedDatabaseUrl`; этот test не требует PostgreSQL.

- [ ] **Step 2: Подтвердить FAIL**

Run: `PCA_TEST_POSTGRES_URL=postgres://park:park@localhost:5432/park_test cargo test -p pca-api --features postgres-tests --test postgres_repository backend_composition`.
Expected: FAIL, composition пока жёстко создаёт SQLite.

- [ ] **Step 3: Вынести общую сборку приложения**

`build_app_with_repositories` содержит текущие owner bootstrap, CloudStore и HuggingFaceService construction. `build_app` только выбирает конкретную пару `Arc` и делегирует. Не создавать enum pool и не протаскивать SQL dialect в application/API handlers.

- [ ] **Step 4: Сделать общий test backend factory**

Без env factory создаёт прежний SQLite repository. При `PCA_TEST_POSTGRES_URL` `common/postgres.rs` создаёт уникальную schema, настраивает каждое pooled connection через `PgConnectOptions::options([("search_path", schema)])`, явно вызывает `migrate` и `seed_default_classes`, затем возвращает PostgreSQL Arc pair. Схемы не удаляются автоматически во время теста; test database должна быть disposable.

Общие `test_app`, `test_app_with_security` и новый `test_app_with_revision_limit` получают repositories из factory и вызывают `build_app_with_repositories`, сохраняя прежний owner bootstrap. `revisions_api.rs` использует общий `test_app_with_revision_limit`. `annotations_api.rs::post_twice_increments_revision` проверяет revision через существующий `GET /api/annotations/scene-a.pcd/revisions`, а не через `SqlitePool`. `huggingface_api.rs` получает repository/auth pair из factory, сохраняя свои mock client и ручной `AppState`.

SQLite-specific `import_storage.rs`, `session_migrations.rs` и unit tests `sqlite.rs` не переписываются и не претендуют на PostgreSQL.

- [ ] **Step 5: Прогнать один и тот же HTTP contract на двух backends**

Run SQLite:

```bash
env -u PCA_TEST_POSTGRES_URL cargo test -p pca-api --tests
```

Run PostgreSQL:

```bash
PCA_TEST_POSTGRES_URL=postgres://park:park@localhost:5432/park_test cargo test -p pca-api --features postgres-tests --tests
```

Expected: обе команды PASS; PostgreSQL run включает auth, annotations v1/v2, classes, scenes, revisions, review и HuggingFace content tests.

- [ ] **Step 6: Commit**

```bash
git add packages/api/src/lib.rs packages/api/tests/common/mod.rs packages/api/tests/common/postgres.rs packages/api/tests/postgres_repository.rs packages/api/tests/revisions_api.rs packages/api/tests/annotations_api.rs packages/api/tests/huggingface_api.rs && git commit -m "#156 Run API contracts on PostgreSQL"
```

### Task 7: PostgreSQL Compose path и CI gate

**Files:**
- Create: `compose.postgres.yaml`
- Modify: `docker/api.Dockerfile`
- Modify: `.github/workflows/ci.yml`
- Modify: `.env.example`

**Interfaces:**
- Consumes: binaries `postgres-migrate`, `postgres-seed-defaults`, PostgreSQL URL selection из Task 6.
- Produces: documented command `docker compose -f compose.yaml -f compose.postgres.yaml up --build`.
- Produces: CI env `PCA_TEST_POSTGRES_URL=postgres://park:park@localhost:5432/park_test`.

- [ ] **Step 1: Добавить failing Compose config check**

Run:

```bash
docker compose -f compose.yaml -f compose.postgres.yaml config
```

Expected: FAIL, override отсутствует.

- [ ] **Step 2: Добавить PostgreSQL override**

`compose.postgres.yaml` добавляет:

- `postgres:17-alpine`, user/database `park`, password из `POSTGRES_PASSWORD` с default `park` только для local development, named volume `postgres-data`, healthcheck `pg_isready`.
- one-shot `postgres-init` на том же API image: `postgres-migrate && postgres-seed-defaults`, запуск после healthy PostgreSQL.
- `api.DATABASE_URL=postgres://park:${POSTGRES_PASSWORD:-park}@postgres:5432/park`; `api` зависит от успешного `postgres-init`.
- `postgres-init` выполняется перед API, но не входит в restart policy API. Обычный `compose.yaml` остаётся SQLite и не получает dependency на PostgreSQL.

В `api.Dockerfile` копировать `pca-api`, `postgres-migrate`, `postgres-seed-defaults`; release build по-прежнему один `cargo build --release -p pca-api`.

- [ ] **Step 3: Проверить fresh install и повторный init**

Run:

```bash
docker compose -f compose.yaml -f compose.postgres.yaml up -d --build --wait
```

Expected: PostgreSQL healthy → `postgres-init` завершается с exit 0 → API стартует без migration logs. Проверить `docker compose … ps`, logs init/API и HTTP smoke: login owner, v1/v2 save/load, classes, revisions и review. HF content проверяется mock-based HTTP suite из Task 6, без обязательного внешнего HF download во время Compose smoke. Повторный `up -d --build --wait` не меняет классы и схему. Остановить временные контейнеры после проверки обычным `docker compose … stop`; volume не удалять.

- [ ] **Step 4: Добавить PostgreSQL service в Rust CI**

В `jobs.rust` добавить `services.postgres` с `POSTGRES_USER: park`, `POSTGRES_PASSWORD: park`, `POSTGRES_DB: park_test`, опубликованным портом `5432:5432` и health options. Добавить отдельные steps:

```yaml
- name: Test (SQLite)
  run: cargo test --workspace

- name: Test (PostgreSQL)
  run: cargo test -p pca-api --features postgres-tests --tests
  env:
    PCA_TEST_POSTGRES_URL: postgres://park:park@localhost:5432/park_test

- name: Clippy (PostgreSQL tests)
  run: cargo clippy -p pca-api --all-targets --features postgres-tests -- -D warnings
```

Сохранить существующие fmt, обычный clippy и остальные jobs без ослабления.

- [ ] **Step 5: Commit**

```bash
git add compose.postgres.yaml docker/api.Dockerfile .github/workflows/ci.yml .env.example && git commit -m "#156 Add PostgreSQL deployment and CI"
```

### Task 8: ADR, документация и полная приёмка

**Files:**
- Modify: `docs/adr.md`
- Modify: `docs/superpowers/specs/2026-12-04-postgresql-command-production-design.md`
- Modify: `README.md`
- Modify: `AGENTS.md`
- Modify: `packages/api/AGENTS.md`

**Interfaces:**
- Consumes: фактически реализованные команды и constraints из Tasks 1–7.
- Produces: ADR-031, superseding ADR-028; документация только о реально работающем PostgreSQL core.

- [ ] **Step 1: Зафиксировать архитектурное решение**

Пользовательское утверждение спецификации и этого плана является входным условием Task 1. Добавить ADR-031 `PostgreSQL как командный system of record; SQLite — ограниченный transition profile`: драйверы командного производства, separate repository, schema init job, `jsonb`, FS остаётся на этом этапе, этапность A–H. ADR-028 пометить `Superseded by ADR-031` без переписывания исторического текста. В спецификации изменить статус на `approved; этап A реализован` только после зелёных проверок; не отмечать B–H выполненными.

- [ ] **Step 2: Обновить запуск и env**

README должен различать:

- существующий SQLite `docker compose up --build`;
- PostgreSQL `docker compose -f compose.yaml -f compose.postgres.yaml up --build`;
- ручной `DATABASE_URL=postgres://… cargo run -p pca-api --bin postgres-migrate`, затем fresh install `postgres-seed-defaults`, затем API;
- `PCA_TEST_POSTGRES_URL` для второго прогона HTTP contracts;
- предупреждение, что SQLite→PostgreSQL data migration ещё не реализована и PostgreSQL path на этом этапе предназначен для fresh installs/test, не для cutover существующих production данных.

Обновить архитектурные таблицы и `packages/api/AGENTS.md`: SQLx SQLite + PostgreSQL, два backend, запрет startup migrations для PG.

- [ ] **Step 3: Выполнить форматирование и полные проверки**

Run:

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
PCA_TEST_POSTGRES_URL=postgres://park:park@localhost:5432/park_test cargo test -p pca-api --features postgres-tests --tests
corepack pnpm agent:check
```

Expected: все команды exit 0. Если `agent:check` не включает PostgreSQL test, это не считается заменой отдельной PG команды. Проверить `git diff --check` и отсутствие секретов/реальных credentials в tracked files.

- [ ] **Step 4: Проверить acceptance criteria этапа A**

- Backend contract tests PASS на PostgreSQL без SQLite-файла.
- Auth, classes, scenes, v1/v2 annotations, revisions/retention, review и HF content покрыты прежним HTTP contract.
- Fresh install выполняется документированным init path; schema-only init не seed-ит classes/users.
- Два одновременных API repository connects не меняют схему; migrations принадлежат отдельному init job.
- Нет expected revision, assignment, search, asset/S3, outbox или SQLite migrator в scope этого PR.

- [ ] **Step 5: Commit и подготовить PR без merge**

```bash
git add docs README.md AGENTS.md packages/api/AGENTS.md
git commit -m "#156 Document PostgreSQL core deployment"
git push -u origin 156-postgresql-core
```

После push дождаться зелёного CI, провести отдельное ревью и оформить PR через `gh` с body файлом. Не merge без явной команды пользователя. PR должен явно указывать: этап A завершён, миграция существующих SQLite-установок остаётся этапом B, issue #156 не закрывается этим PR.
