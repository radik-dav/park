# HttpOnly Cookie Sessions Implementation Plan

> **Superseded (2026-11-29):** решением пользователя переходный период отменён —
> Bearer-транспорт и legacy-миграция `pca.auth.token` удалены сразу. Этот план
> сохранён как исторический документ; шаги про Bearer и follow-up на его удаление
> больше не выполнять. Актуальное состояние — ADR-030 в `docs/adr.md`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Перевести web на `HttpOnly`-cookie `park_session`, сохранить уже выданные Bearer-сессии на переходный период и добавить CSRF/Origin-защиту без смены схемы БД.

**Architecture:** `main` один раз валидирует auth/cors env в `SecurityConfig`; `build_app` передаёт конфигурацию в состояние и CORS. Единый `AuthUser` извлекает Bearer или cookie, проверяет сессию и Origin, а auth handlers выдают/очищают cookie. Web использует `credentials: 'include'`, подтверждает принятие cookie контрольным `me` и только затем удаляет legacy-токен.

**Tech Stack:** Rust 2024, axum 0.8, tower-http 0.7, sqlx 0.9.1/SQLite, chrono, React 19, TypeScript strict, Zustand 5, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-11-23-httponly-cookie-sessions-design.md` (Approved).

## Global Constraints

- Cookie: `park_session`, без `Domain`, `Path=/`, `HttpOnly`, `SameSite=Strict`; `Secure` по умолчанию включён.
- `PCA_AUTH_COOKIE_SECURE=false` — единственный HTTP-mode; неверное значение останавливает запуск API.
- `PCA_CORS_ORIGINS` — строгий exact-match allowlist; пустой/невалидный элемент или `*` останавливают запуск.
- Bearer — только переходный механизм; login возвращает `{user}`, поле `token` удалено.
- Миграция не продлевает серверный `expires_at`; legacy-токен удаляется только после cookie-only `GET /api/auth/me` → 200.
- Все `/api/auth/*` возвращают `Cache-Control: no-store`.
- Новых crate-зависимостей нет; cookie разбираются и формируются вручную.
- UI и пользовательские ошибки — на русском; TypeScript без `any` и non-null assertion; Rust без `unwrap()`/`expect()` в прод-коде.
- FSD-импорты остаются однонаправленными; все web API-запросы проходят через `apiFetch`.
- Каждая задача завершается тестами и коммитом `#149 …`; merge в `main` только по явной команде пользователя.

## File Structure

- `packages/api/src/api/security.rs` — `SecurityConfig`, строгий разбор env, Origin allowlist и CORS credentials.
- `packages/api/src/api/session_cookie.rs` — единственное место сборки, очистки и чтения `park_session`.
- `packages/api/src/api/auth_extractor.rs` — выбор Bearer/cookie, срок сессии, порядок 401 → 403.
- `packages/api/src/api/handlers/auth.rs` — login/me/logout и Bearer → cookie.
- `packages/api/src/api/mod.rs` — auth no-store слой и маршруты; env здесь больше не читаются.
- `packages/api/src/application/auth.rs` — `SessionIdentity` и обновлённый порт `find_session`.
- `packages/api/src/infrastructure/sqlite.rs` — выборка пользователя вместе с `expires_at`.
- `packages/web/src/shared/api/api-client.ts` — credentials и manual/global 401 без автоматического Bearer.
- `packages/web/src/shared/api/legacy-auth-token.ts` — единственный legacy-доступ к `pca.auth.token`.
- `packages/web/src/features/auth/api/auth-api.ts` — typed login/me/logout без token в ответе.
- `packages/web/src/features/auth/model/use-auth-store.ts` — двухшаговая проверка cookie и миграция.
- `packages/web/e2e/auth-session.spec.ts` — cookie login/reload/logout и legacy-миграция.
- `README.md`, `.env.example`, `compose.yaml`, `docs/adr.md`, `AGENTS.md`, package `AGENTS.md` — эксплуатация и контракты.

---

### Task 1: Typed SecurityConfig и строгий CORS

**Files:**
- Create: `packages/api/src/api/security.rs`
- Modify: `packages/api/src/lib.rs`, `packages/api/src/main.rs`, `packages/api/src/api/mod.rs`
- Test: `packages/api/src/api/security.rs`, `packages/api/tests/auth_api.rs`, `packages/api/tests/common/mod.rs`, `packages/api/tests/revisions_api.rs`

**Interfaces:**
- Consumes: текущие `build_app(...)` и `api::router(AppState)`.
- Produces: `SecurityConfig::parse(Option<&str>, Option<&str>)`, `SecurityConfig::default()`, `SecurityConfig { cookie_secure, allowed_origins }`, `cors_layer(&SecurityConfig)`; последний аргумент `build_app(..., security: SecurityConfig)`.

- [ ] **Step 1: Написать failing unit-тесты конфигурации**

Добавить в новый `security.rs` тестовый модуль:

```rust
#[cfg(test)]
mod tests {
    use super::SecurityConfig;

    #[test]
    fn defaults_are_secure_and_dev_only() {
        let config = SecurityConfig::parse(None, None).expect("default config");
        assert!(config.cookie_secure);
        assert_eq!(config.allowed_origins.len(), 2);
    }

    #[test]
    fn parses_explicit_http_mode_and_origins() {
        let config = SecurityConfig::parse(
            Some("false"),
            Some("https://park.example, http://localhost:5183"),
        )
        .expect("valid config");
        assert!(!config.cookie_secure);
        assert_eq!(config.allowed_origins.len(), 2);
    }

    #[test]
    fn rejects_invalid_secure_empty_and_wildcard_origins() {
        assert!(SecurityConfig::parse(Some("yes"), None).is_err());
        assert!(SecurityConfig::parse(None, Some("")).is_err());
        assert!(SecurityConfig::parse(None, Some("https://a.example,,https://b.example")).is_err());
        assert!(SecurityConfig::parse(None, Some("*")).is_err());
        assert!(SecurityConfig::parse(None, Some("bad\norigin")).is_err());
    }
}
```

- [ ] **Step 2: Запустить тест и подтвердить FAIL**

Run: `cargo test -p pca-api api::security::tests`
Expected: FAIL — модуль `api::security` и `SecurityConfig` ещё не реализованы.

- [ ] **Step 3: Реализовать SecurityConfig и CORS**

```rust
use std::str::FromStr;

use axum::http::{HeaderValue, Method, header::{AUTHORIZATION, CONTENT_TYPE}};
use tower_http::cors::{AllowOrigin, CorsLayer};

#[derive(Clone, Debug)]
pub struct SecurityConfig {
    pub cookie_secure: bool,
    pub allowed_origins: Vec<HeaderValue>,
}

#[derive(Debug, thiserror::Error)]
pub enum SecurityConfigError {
    #[error("PCA_AUTH_COOKIE_SECURE должен быть true или false: {0}")]
    InvalidCookieSecure(String),
    #[error("PCA_CORS_ORIGINS содержит пустой или невалидный origin: {0}")]
    InvalidCorsOrigins(String),
}

impl SecurityConfig {
    pub fn parse(
        cookie_secure: Option<&str>,
        origins: Option<&str>,
    ) -> Result<Self, SecurityConfigError> {
        let cookie_secure = match cookie_secure {
            None | Some("true") => true,
            Some("false") => false,
            Some(value) => return Err(SecurityConfigError::InvalidCookieSecure(value.to_string())),
        };
        let allowed_origins = match origins {
            None => vec![
                HeaderValue::from_static("http://localhost:5173"),
                HeaderValue::from_static("http://127.0.0.1:5173"),
            ],
            Some(raw) => raw
                .split(',')
                .map(|item| {
                    let origin = item.trim();
                    if origin.is_empty() || origin == "*" {
                        return Err(SecurityConfigError::InvalidCorsOrigins(origin.to_string()));
                    }
                    HeaderValue::from_str(origin)
                        .map_err(|_| SecurityConfigError::InvalidCorsOrigins(origin.to_string()))
                })
                .collect::<Result<Vec<_>, _>>()?,
        };
        Ok(Self { cookie_secure, allowed_origins })
    }
}

impl Default for SecurityConfig {
    fn default() -> Self {
        Self {
            cookie_secure: true,
            allowed_origins: vec![
                HeaderValue::from_static("http://localhost:5173"),
                HeaderValue::from_static("http://127.0.0.1:5173"),
            ],
        }
    }
}

pub fn cors_layer(config: &SecurityConfig) -> CorsLayer {
    CorsLayer::new()
        .allow_origin(AllowOrigin::list(config.allowed_origins.clone()))
        .allow_methods([Method::GET, Method::POST, Method::PUT, Method::PATCH, Method::DELETE])
        .allow_headers([CONTENT_TYPE, AUTHORIZATION])
        .allow_credentials(true)
}
```

Integration-тесты с нестандартной конфигурацией вызывают `SecurityConfig::parse(...).expect(...)` в своём тестовом модуле; в библиотеку тестовый конструктор не добавляется.

В `AppState` добавить `pub security: SecurityConfig`; `build_app` принимает `security: SecurityConfig` последним аргументом и сохраняет его в state. `api::router` вызывает `cors_layer(&state.security)` до `.with_state(state)`. Старый `fn cors_layer()` и чтение env из `api/mod.rs` удалить.

В `main.rs`:

```rust
let security = pca_api::api::security::SecurityConfig::parse(
    env::var("PCA_AUTH_COOKIE_SECURE").ok().as_deref(),
    env::var("PCA_CORS_ORIGINS").ok().as_deref(),
)?;
tracing::info!(
    cookie_secure = security.cookie_secure,
    allowed_origins = ?security.allowed_origins,
    "Конфигурация auth/cors загружена"
);
if !security.cookie_secure {
    tracing::warn!("Secure-cookie отключены; для защиты сессии используйте HTTPS");
}
```

Передать `security` последним аргументом `build_app`. В `tests/common/mod.rs` и `tests/revisions_api.rs` добавить `pca_api::api::security::SecurityConfig::default()` последним аргументом.

- [ ] **Step 4: Добавить failing integration-тест CORS credentials**

```rust
#[tokio::test]
async fn cors_allows_credentials_only_for_configured_origin() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let response = app
        .oneshot(
            Request::options("/api/scenes")
                .header("Origin", "http://localhost:5173")
                .header("Access-Control-Request-Method", "GET")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(
        response.headers().get("access-control-allow-credentials")
            .and_then(|value| value.to_str().ok()),
        Some("true")
    );
}
```

- [ ] **Step 5: Прогнать backend-тесты и зафиксировать задачу**

Run: `cargo test -p pca-api`
Expected: PASS, включая новые config/CORS-тесты.

```bash
git add packages/api/src packages/api/tests
git commit -m "#149 Add typed cookie and CORS security config"
```

---

### Task 2: Cookie codec и срок серверной сессии

**Files:**
- Create: `packages/api/src/api/session_cookie.rs`
- Modify: `packages/api/src/api/mod.rs`, `packages/api/src/application/auth.rs`, `packages/api/src/infrastructure/sqlite.rs`
- Test: `packages/api/src/api/session_cookie.rs`, `packages/api/src/infrastructure/sqlite.rs`

**Interfaces:**
- Consumes: `SecurityConfig.cookie_secure`, существующие `User` и `sessions.expires_at`.
- Produces: `SESSION_COOKIE_NAME`, `build_session_cookie`, `clear_session_cookie`, `read_session_cookie`; `SessionIdentity { user, expires_at }`, `AuthRepository::find_session`.

- [ ] **Step 1: Написать failing cookie unit-тесты**

```rust
#[cfg(test)]
mod tests {
    use axum::http::{HeaderMap, HeaderValue, header::COOKIE};
    use super::{build_session_cookie, clear_session_cookie, read_session_cookie};

    #[test]
    fn builds_secure_cookie_and_clear_cookie() {
        let value = build_session_cookie("abc_123", 2_592_000, true).expect("cookie");
        let text = value.to_str().expect("cookie text");
        assert!(text.starts_with("park_session=abc_123; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000"));
        assert!(text.ends_with("; Secure"));
        let cleared = clear_session_cookie(false).expect("clear cookie");
        assert!(cleared.to_str().expect("clear text").contains("Max-Age=0"));
        assert!(!cleared.to_str().expect("clear text").contains("Secure"));
    }

    #[test]
    fn reads_exact_name_and_rejects_duplicates() {
        let mut headers = HeaderMap::new();
        headers.insert(COOKIE, HeaderValue::from_static("other=x; park_session=abc_123"));
        assert_eq!(read_session_cookie(&headers).expect("cookie").as_deref(), Some("abc_123"));
        headers.insert(COOKIE, HeaderValue::from_static("park_session=a; park_session=b"));
        assert!(read_session_cookie(&headers).is_err());
    }
}
```

- [ ] **Step 2: Запустить тесты и подтвердить FAIL**

Run: `cargo test -p pca-api api::session_cookie::tests`
Expected: FAIL — модуль и функции отсутствуют.

- [ ] **Step 3: Реализовать cookie codec без новых зависимостей**

```rust
use axum::http::{HeaderMap, HeaderValue, header::{COOKIE, SET_COOKIE}};

use crate::api::errors::ApiError;

pub const SESSION_COOKIE_NAME: &str = "park_session";

pub fn build_session_cookie(
    token: &str,
    max_age_seconds: i64,
    secure: bool,
) -> Result<HeaderValue, ApiError> {
    let mut value = format!(
        "{SESSION_COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={max_age_seconds}"
    );
    if secure {
        value.push_str("; Secure");
    }
    HeaderValue::from_str(&value).map_err(|_| ApiError::Internal)
}

pub fn clear_session_cookie(secure: bool) -> Result<HeaderValue, ApiError> {
    build_session_cookie("", 0, secure)
}

pub fn read_session_cookie(headers: &HeaderMap) -> Result<Option<String>, ApiError> {
    let mut found: Option<String> = None;
    for header in headers.get_all(COOKIE) {
        let text = header
            .to_str()
            .map_err(|_| ApiError::Unauthorized("Некорректная сессионная cookie".to_string()))?;
        for item in text.split(';') {
            let Some((name, value)) = item.trim().split_once('=') else {
                continue;
            };
            if name != SESSION_COOKIE_NAME {
                continue;
            }
            if found.is_some() || value.is_empty() {
                return Err(ApiError::Unauthorized(
                    "Некорректная сессионная cookie".to_string(),
                ));
            }
            found = Some(value.to_string());
        }
    }
    Ok(found)
}

pub fn set_cookie_header(response: &mut axum::response::Response, value: HeaderValue) {
    response.headers_mut().append(SET_COOKIE, value);
}
```

Подключить `pub mod session_cookie;` в `api/mod.rs`.

- [ ] **Step 4: Изменить порт сессии через failing repository-тест**

В существующем тесте живой/истёкшей сессии проверять не только username, но и срок:

```rust
let found = repo.find_session("token-hash-live").await.expect("lookup");
let identity = found.expect("live session");
assert_eq!(identity.user.username.as_str(), "ann");
assert_eq!(identity.expires_at, "2999-01-01 00:00:00");
assert!(repo.find_session("token-hash-dead").await.expect("lookup").is_none());
```

Run: `cargo test -p pca-api infrastructure::sqlite::tests`
Expected: FAIL — `find_session` и `SessionIdentity` отсутствуют.

- [ ] **Step 5: Реализовать SessionIdentity и SQL-выборку**

В `application/auth.rs`:

```rust
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SessionIdentity {
    pub user: User,
    pub expires_at: String,
}
```

В `AuthRepository` заменить `find_session_user` на:

```rust
async fn find_session(
    &self,
    token_sha256: &str,
) -> Result<Option<SessionIdentity>, AuthError>;
```

В SQLite использовать:

```rust
let row: Option<(i64, String, String, String)> = sqlx::query_as(
    "SELECT u.id, u.username, u.role, s.expires_at
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_sha256 = ?1 AND s.expires_at > datetime('now')",
)
.bind(token_sha256)
.fetch_optional(&self.pool)
.await?;
Ok(row.map(|(id, username, role, expires_at)| SessionIdentity {
    user: user_from_row(id, username, &role),
    expires_at,
}))
```

Использовать существующий `user_from_row`: он сохраняет деградацию неизвестной роли до annotator без паники и не меняет текущую политику прав.

- [ ] **Step 6: Прогнать тесты и зафиксировать задачу**

Run: `cargo test -p pca-api`
Expected: старые вызовы extractor могут не компилироваться до Task 3; в этом случае сначала обновить только их `find_session_user` → `find_session` и маппинг `identity.user`, сохраняя текущее Bearer-поведение. Итог: PASS.

```bash
git add packages/api/src
git commit -m "#149 Add cookie codec and session expiry"
```

---

### Task 3: Bearer/cookie extractor, CSRF и auth endpoints

**Files:**
- Modify: `packages/api/src/api/security.rs`, `packages/api/src/api/session_cookie.rs`, `packages/api/src/api/auth_extractor.rs`, `packages/api/src/api/handlers/auth.rs`, `packages/api/src/api/handlers/annotations.rs`, `packages/api/src/api/handlers/review.rs`, `packages/api/src/api/mod.rs`
- Test: `packages/api/tests/common/mod.rs`, `packages/api/tests/auth_api.rs`

**Interfaces:**
- Consumes: `SecurityConfig`, cookie codec и `AuthRepository::find_session` из Tasks 1–2.
- Produces: `AuthTransport::{Bearer,Cookie}`, `AuthUser { user, token, transport, expires_at }`, `SessionCredential { token, transport }`, `session_credential(&HeaderMap) -> Result<Option<SessionCredential>, ApiError>`, `ensure_allowed_origin`; login/me/logout с Set-Cookie и no-store.

- [ ] **Step 1: Перевести общий login-хелпер на Set-Cookie через failing тест**

В `tests/common/mod.rs` сохранить сигнатуру `login_token`, но читать cookie:

```rust
pub async fn login_token_as(app: &axum::Router, username: &str, password: &str) -> String {
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/auth/login")
                .header("content-type", "application/json")
                .body(Body::from(json!({ "username": username, "password": password }).to_string()))
                .expect("request"),
        )
        .await
        .expect("response");
    let set_cookie = response
        .headers()
        .get(axum::http::header::SET_COOKIE)
        .expect("set-cookie")
        .to_str()
        .expect("cookie text");
    set_cookie
        .split(';')
        .next()
        .and_then(|pair| pair.strip_prefix("park_session="))
        .expect("session cookie")
        .to_string()
}

pub async fn login_token(app: &axum::Router) -> String {
    login_token_as(app, TEST_OWNER_USERNAME, TEST_OWNER_PASSWORD).await
}
```

В `auth_api.rs` изменить тест входа: статус 200, `body.get("token").is_none()`, user сохраняется, Set-Cookie содержит все обязательные атрибуты. Убрать три чтения `body["token"]`; для annotator вызывать `common::login_token_as(&app, "ann", "ann-password").await` после `create_user`.

Run: `cargo test -p pca-api --test auth_api`
Expected: FAIL — login пока возвращает token и не ставит cookie.

- [ ] **Step 2: Добавить failing cookie/CSRF/no-store integration-тесты**

Добавить helper и тесты:

```rust
fn session_cookie(token: &str) -> String {
    format!("park_session={token}")
}

#[tokio::test]
async fn cookie_authenticates_and_csrf_runs_after_session_check() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;

    let me = app
        .clone()
        .oneshot(
            Request::get("/api/auth/me")
                .header(axum::http::header::COOKIE, session_cookie(&token))
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(me.status(), StatusCode::OK);

    let forbidden = app
        .clone()
        .oneshot(
            Request::delete("/api/scenes/1")
                .header(axum::http::header::COOKIE, session_cookie(&token))
                .header("Origin", "https://evil.example")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(forbidden.status(), StatusCode::FORBIDDEN);

    let dead = app
        .oneshot(
            Request::delete("/api/scenes/1")
                .header(axum::http::header::COOKIE, "park_session=dead")
                .header("Origin", "https://evil.example")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(dead.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn login_rejects_foreign_origin_and_auth_responses_are_not_cached() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let response = app
        .clone()
        .oneshot(
            Request::post("/api/auth/login")
                .header("content-type", "application/json")
                .header("Origin", "https://evil.example")
                .body(Body::from(json!({"username":"owner","password":"test-owner-password"}).to_string()))
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::FORBIDDEN);
    assert_eq!(
        response.headers().get("cache-control").and_then(|v| v.to_str().ok()),
        Some("no-store")
    );
}

#[tokio::test]
async fn logout_ignores_origin_and_clears_cookie() {
    let dir = tempdir().expect("tempdir");
    let app = common::test_app(&dir).await;
    let token = common::login_token(&app).await;
    let response = app
        .oneshot(
            Request::post("/api/auth/logout")
                .header(axum::http::header::COOKIE, session_cookie(&token))
                .header("Origin", "https://evil.example")
                .body(Body::empty())
                .expect("request"),
        )
        .await
        .expect("response");
    assert_eq!(response.status(), StatusCode::OK);
    let set_cookie = response.headers().get("set-cookie").expect("clear cookie").to_str().expect("text");
    assert!(set_cookie.contains("park_session=;"));
    assert!(set_cookie.contains("Max-Age=0"));
}
```

Также добавить тесты: валидная cookie + разрешённый Origin проходит до handler; missing Origin на mutation → 403; Bearer + любой Origin не подвергается CSRF; duplicate `park_session` → 401; `me` с Bearer ставит cookie с Max-Age не больше исходного остатка; все login/me/logout ответы имеют no-store.

- [ ] **Step 3: Запустить integration-тесты и подтвердить FAIL**

Run: `cargo test -p pca-api --test auth_api`
Expected: FAIL на отсутствующих cookie, CSRF и no-store.

- [ ] **Step 4: Реализовать Origin allowlist и транспорт сессии**

В `security.rs`:

```rust
use axum::http::{HeaderMap, header::ORIGIN};
use crate::api::errors::ApiError;

pub fn ensure_allowed_origin(
    headers: &HeaderMap,
    origin_required: bool,
    config: &SecurityConfig,
) -> Result<(), ApiError> {
    let origin = headers.get(ORIGIN);
    if origin.is_none() && !origin_required {
        return Ok(());
    }
    let allowed = origin.is_some_and(|candidate| {
        config.allowed_origins.iter().any(|allowed| allowed == candidate)
    });
    if allowed {
        return Ok(());
    }
    let rejected = origin
        .and_then(|value| value.to_str().ok())
        .unwrap_or("<absent>");
    tracing::warn!(origin = rejected, "CSRF Origin отклонён; проверьте PCA_CORS_ORIGINS");
    Err(ApiError::Forbidden("Запрос отклонён проверкой происхождения".to_string()))
}
```

В `auth_extractor.rs` определить:

```rust
pub enum AuthTransport {
    Bearer,
    Cookie,
}

pub struct SessionCredential {
    pub token: String,
    pub transport: AuthTransport,
}

pub struct AuthUser {
    pub user: User,
    pub token: String,
    pub transport: AuthTransport,
    pub expires_at: String,
}

pub fn session_credential(headers: &HeaderMap) -> Result<Option<SessionCredential>, ApiError> {
    if let Some(value) = headers.get(AUTHORIZATION) {
        let token = value
            .to_str()
            .ok()
            .and_then(|value| value.strip_prefix("Bearer "))
            .filter(|token| !token.is_empty())
            .ok_or_else(|| ApiError::Unauthorized("Требуется авторизация".to_string()))?;
        return Ok(Some(SessionCredential {
            token: token.to_string(),
            transport: AuthTransport::Bearer,
        }));
    }
    let Some(token) = read_session_cookie(headers)? else {
        return Ok(None);
    };
    Ok(Some(SessionCredential { token, transport: AuthTransport::Cookie }))
}
```

В `FromRequestParts<AppState> for AuthUser`: получить credential или 401, вызвать `find_session(sha256)`, при отсутствии identity 401. Для cookie и методов кроме GET/HEAD/OPTIONS вызвать `ensure_allowed_origin(&parts.headers, true, &state.security)` **после** успешной проверки сессии. Вернуть `AuthUser { user: identity.user, token: credential.token, transport: credential.transport, expires_at: identity.expires_at }`.

`RequireOwner` использует `auth.user`; `annotations.rs` и `review.rs` заменяют `auth.0` на `auth.user`. Невалидный Bearer никогда не fallback'ится в cookie.

- [ ] **Step 5: Реализовать login/me/logout**

Login сначала вызывает `ensure_allowed_origin(&headers, false, &state.security)`, затем сохраняет прежнюю проверку пароля и создание сессии. Успешный ответ:

```rust
let cookie = build_session_cookie(
    &token,
    SESSION_TTL_DAYS * 24 * 60 * 60,
    state.security.cookie_secure,
)?;
let mut response = Json(json!({ "user": user_json(&user) })).into_response();
set_cookie_header(&mut response, cookie);
Ok(response)
```

Тип результата login — `Result<Response, ApiError>`; тело больше не содержит `token`.

Me сохраняет `{user}` и только для Bearer добавляет cookie той же сессии:

```rust
let expires_at = chrono::NaiveDateTime::parse_from_str(
    &auth.expires_at,
    "%Y-%m-%d %H:%M:%S",
)
.map_err(|_| ApiError::Internal)?;
let remaining = (expires_at - chrono::Utc::now().naive_utc())
    .num_seconds()
    .max(1);
let mut response = Json(json!({ "user": user_json(&auth.user) })).into_response();
if matches!(auth.transport, AuthTransport::Bearer) {
    let cookie = build_session_cookie(
        &auth.token,
        remaining,
        state.security.cookie_secure,
    )?;
    set_cookie_header(&mut response, cookie);
}
Ok(response)
```

Logout не использует `AuthUser` и не вызывает Origin-проверку. `session_credential(&headers).ok().flatten()` даёт кандидата на удаление; `delete_session` выполняется с `?`, поэтому сбой БД остаётся 5xx. При успехе возвращается 200 и `clear_session_cookie(state.security.cookie_secure)`, включая отсутствующую/истёкшую сессию.

- [ ] **Step 6: Добавить no-store на все auth responses**

В `api/mod.rs`:

```rust
async fn auth_no_store(request: Request<Body>, next: Next) -> Response {
    let is_auth = request.uri().path().starts_with("/api/auth/");
    let mut response = next.run(request).await;
    if is_auth {
        response.headers_mut().insert(
            axum::http::header::CACHE_CONTROL,
            HeaderValue::from_static("no-store"),
        );
    }
    response
}
```

Добавить `.layer(axum::middleware::from_fn(auth_no_store))` внешним слоем так, чтобы он покрывал и CORS preflight, и ошибки handlers. Импортировать точные axum `Body`, `Request`, `Next`, `Response` без глобального middleware для остальных путей.

- [ ] **Step 7: Прогнать backend проверки и зафиксировать задачу**

Run: `cargo test -p pca-api && cargo clippy -p pca-api --all-targets -- -D warnings && cargo fmt --all --check`
Expected: PASS без warnings; все прежние Bearer integration-тесты работают через Set-Cookie helper.

```bash
git add packages/api/src packages/api/tests
git commit -m "#149 Add cookie sessions and Origin protection"
```

---

### Task 4: Web credentials, подтверждение cookie и legacy-миграция

**Files:**
- Create: `packages/web/src/shared/api/legacy-auth-token.ts`
- Modify: `packages/web/src/shared/api/api-client.ts`, `packages/web/src/shared/api/index.ts`, `packages/web/src/features/auth/api/auth-api.ts`, `packages/web/src/features/auth/model/use-auth-store.ts`
- Test: `packages/web/src/shared/api/api-client.test.ts`, `packages/web/src/features/auth/model/use-auth-store.test.ts`

**Interfaces:**
- Consumes: backend `{user}` login, cookie/Bearer `me`, logout и no-store из Task 3.
- Produces: `ApiFetchInit.unauthorized: 'global' | 'manual'`, `getLegacyAuthToken()`, `clearLegacyAuthToken()`, `fetchCurrentUser(legacyToken?)`; auth-store никогда не записывает новый токен.

- [ ] **Step 1: Написать failing api-client тесты**

Заменить Bearer/localStorage-тесты на:

```ts
it('всегда передаёт credentials и сохраняет явный Authorization', async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)

  await apiFetch('/api/scenes', { headers: { Authorization: 'Bearer legacy' } })

  const init = lastCallInit(fetchMock)
  expect(init.credentials).toBe('include')
  expect(init.headers.get('Authorization')).toBe('Bearer legacy')
})

it('не читает pca.auth.token автоматически', async () => {
  window.localStorage.setItem('pca.auth.token', 'legacy')
  const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
  vi.stubGlobal('fetch', fetchMock)

  await apiFetch('/api/scenes')

  const init = lastCallInit(fetchMock)
  expect(init.headers.get('Authorization')).toBeNull()
})

it('manual 401 не вызывает global handler, обычный 401 вызывает', async () => {
  const handler = vi.fn()
  setUnauthorizedHandler(handler)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })))

  await apiFetch('/api/auth/me', { unauthorized: 'manual' })
  expect(handler).not.toHaveBeenCalled()

  await apiFetch('/api/scenes')
  expect(handler).toHaveBeenCalledTimes(1)
})
```

Расширить локальный `FetchCallInit` полем `readonly credentials: RequestCredentials`.

Run: `corepack pnpm -F web test -- api-client.test.ts`
Expected: FAIL — `credentials` и `unauthorized` ещё не поддержаны, Bearer читается из localStorage.

- [ ] **Step 2: Реализовать apiFetch и изолированный legacy-модуль**

`api-client.ts`:

```ts
export interface ApiFetchInit extends RequestInit {
  readonly unauthorized?: 'global' | 'manual'
}

export async function apiFetch(path: string, init: ApiFetchInit = {}): Promise<Response> {
  const { unauthorized = 'global', ...requestInit } = init
  const headers = new Headers(requestInit.headers)
  const response = await fetch(buildApiUrl(path), {
    ...requestInit,
    credentials: 'include',
    headers,
  })
  if (response.status === 401 && unauthorized === 'global') {
    unauthorizedHandler?.()
  }
  return response
}
```

Удалить `AUTH_TOKEN_STORAGE_KEY`, `getAuthToken`, `setAuthToken` из api-client и barrel. Новый `legacy-auth-token.ts`:

```ts
const LEGACY_AUTH_TOKEN_KEY = 'pca.auth.token'

export function getLegacyAuthToken(): string | null {
  return window.localStorage.getItem(LEGACY_AUTH_TOKEN_KEY)
}

export function clearLegacyAuthToken(): void {
  window.localStorage.removeItem(LEGACY_AUTH_TOKEN_KEY)
}
```

Barrel экспортирует только эти две legacy-функции; новых setter нет.

- [ ] **Step 3: Написать failing auth-store сценарии**

Добавить `mockFetchSequence(...responses)` и тесты:

```ts
function mockFetchSequence(
  ...responses: readonly { status: number; body: unknown }[]
): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn()
  for (const item of responses) {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(item.body), {
        status: item.status,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
  }
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

it('login подтверждает cookie и не пишет localStorage', async () => {
  const fetchMock = mockFetchSequence(
    { status: 200, body: { user: OWNER } },
    { status: 200, body: { user: OWNER } },
  )

  await useAuthStore.getState().login('owner', 'password')

  expect(useAuthStore.getState().status).toBe('authenticated')
  expect(window.localStorage.getItem('pca.auth.token')).toBeNull()
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('login 200 + cookie me 401 объясняет Secure misconfiguration', async () => {
  mockFetchSequence(
    { status: 200, body: { user: OWNER } },
    { status: 401, body: { error: 'Требуется авторизация' } },
  )

  await expect(useAuthStore.getState().login('owner', 'password')).rejects.toThrow(
    'PCA_AUTH_COOKIE_SECURE=false',
  )
  expect(useAuthStore.getState().status).not.toBe('authenticated')
})

it('миграция удаляет legacy только после cookie-only me 200', async () => {
  window.localStorage.setItem('pca.auth.token', 'legacy')
  const fetchMock = mockFetchSequence(
    { status: 200, body: { user: OWNER } },
    { status: 200, body: { user: OWNER } },
  )

  await useAuthStore.getState().checkSession()

  expect(window.localStorage.getItem('pca.auth.token')).toBeNull()
  const firstInit = fetchMock.mock.calls[0]?.[1] as RequestInit
  const secondInit = fetchMock.mock.calls[1]?.[1] as RequestInit
  expect(new Headers(firstInit.headers).get('Authorization')).toBe('Bearer legacy')
  expect(new Headers(secondInit.headers).get('Authorization')).toBeNull()
})

it('миграция 200 + cookie 401 сохраняет legacy', async () => {
  window.localStorage.setItem('pca.auth.token', 'legacy')
  mockFetchSequence(
    { status: 200, body: { user: OWNER } },
    { status: 401, body: { error: 'Требуется авторизация' } },
  )

  await expect(useAuthStore.getState().checkSession()).rejects.toThrow(
    'PCA_AUTH_COOKIE_SECURE=false',
  )
  expect(window.localStorage.getItem('pca.auth.token')).toBe('legacy')
})

it('logout 5xx не имитирует выход', async () => {
  useAuthStore.setState({ status: 'authenticated', user: OWNER })
  mockFetchSequence({ status: 500, body: { error: 'Ошибка' } })

  await expect(useAuthStore.getState().logout()).rejects.toThrow()
  expect(useAuthStore.getState().status).toBe('authenticated')
})
```

Run: `corepack pnpm -F web test -- use-auth-store.test.ts`
Expected: FAIL — текущий login делает один запрос и сохраняет token, logout подавляет 5xx.

- [ ] **Step 4: Реализовать auth API без token**

`auth-api.ts`:

```ts
interface LoginResponse {
  readonly user: AuthUser
}

export async function loginRequest(username: string, password: string): Promise<LoginResponse> {
  const response = await apiFetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
    unauthorized: 'manual',
  })
  if (!response.ok) {
    throw await readApiError(response, 'Не удалось войти: проверьте доступность backend')
  }
  return (await response.json()) as LoginResponse
}

export async function fetchCurrentUser(legacyToken?: string): Promise<AuthUser | null> {
  const headers = legacyToken === undefined
    ? undefined
    : { Authorization: `Bearer ${legacyToken}` }
  const response = await apiFetch('/api/auth/me', {
    headers,
    unauthorized: 'manual',
  })
  if (response.status === 401) {
    return null
  }
  if (!response.ok) {
    throw await readApiError(response, 'Не удалось проверить сессию')
  }
  const body = (await response.json()) as { user: AuthUser }
  return body.user
}

export async function logoutRequest(): Promise<void> {
  const response = await apiFetch('/api/auth/logout', {
    method: 'POST',
    unauthorized: 'manual',
  })
  if (!response.ok) {
    throw await readApiError(response, 'Не удалось выйти: повторите попытку')
  }
}
```

- [ ] **Step 5: Реализовать auth-store с подтверждением cookie**

Канонические сообщения:

```ts
const COOKIE_REJECTED_ERROR =
  'Браузер не принял сессионную cookie. Для HTTP без HTTPS администратору нужно задать PCA_AUTH_COOKIE_SECURE=false'
const BACKEND_UNAVAILABLE_ERROR = 'Не удалось проверить сессию: backend недоступен'
```

Логика store:

```ts
function resetToLogin(): void {
  useAuthStore.setState({ status: 'anonymous', user: null })
  useAppViewStore.getState().openLogin()
}

async function requireCookieUser(): Promise<AuthUser> {
  const user = await fetchCurrentUser()
  if (user === null) {
    throw new Error(COOKIE_REJECTED_ERROR)
  }
  return user
}
```

- Начальный `status` — `checking`, `user: null`.
- `login`: `await loginRequest`, затем `await requireCookieUser`; только после этого `clearLegacyAuthToken`, `set({status:'authenticated', user})`, `openEditor`. Ошибка оставляет `anonymous` и пробрасывается в LoginView.
- `checkSession` без legacy: `fetchCurrentUser`; null → `resetToLogin`, пользователь → authenticated/editor; сетевая/5xx ошибка → checking + throw `BACKEND_UNAVAILABLE_ERROR`.
- `checkSession` с legacy: `fetchCurrentUser(legacy)`; null → `clearLegacyAuthToken` + `resetToLogin`. При 200 вызвать `requireCookieUser`; только после успеха удалить legacy и установить authenticated. 401 контрольного me сохраняет legacy и выбрасывает `COOKIE_REJECTED_ERROR`; сетевой сбой сохраняет legacy и checking.
- `logout`: `await logoutRequest()` без catch; затем clear legacy + `resetToLogin`. Сетевая/5xx сохраняет текущее authenticated состояние.
- Глобальный unauthorized-handler удаляет legacy и вызывает `resetToLogin`; ручные auth 401 его не активируют.

Не добавлять `any`, non-null assertion или второй прямой fetch. В тестах использовать показанные типизированные `as RequestInit` только для `mock.calls`; production-код type assertions для обхода проверок не вводит.

- [ ] **Step 6: Прогнать web проверки и зафиксировать задачу**

Run: `corepack pnpm -F web test && corepack pnpm -F web typecheck && corepack pnpm -F web lint`
Expected: PASS; ни один src-модуль, кроме `legacy-auth-token.ts` и его тестов, не обращается к `pca.auth.token`.

```bash
git add packages/web/src
git commit -m "#149 Migrate web auth to verified cookies"
```

---

### Task 5: E2E cookie-сессий и обновление существующих helpers

**Files:**
- Create: `packages/web/e2e/auth-session.spec.ts`
- Modify: `packages/web/playwright.config.ts`, `packages/web/e2e/image-viewer.spec.ts`
- Test: все `packages/web/e2e/*.spec.ts`

**Interfaces:**
- Consumes: cookie web/API из Tasks 3–4.
- Produces: E2E API стартует с `PCA_AUTH_COOKIE_SECURE=false`; browser helpers используют credentials без localStorage; отдельный legacy-тест получает токен из Set-Cookie.

- [ ] **Step 1: Перевести существующие e2e fetch на cookie**

В `image-viewer.spec.ts` удалить оба чтения `pca.auth.token`. Для `seedReviewedImage` использовать:

```ts
const headers = { 'Content-Type': 'application/json' }
const saveResponse = await fetch(`${baseUrl}/api/annotations`, {
  method: 'POST',
  credentials: 'include',
  headers,
  body: JSON.stringify(annotationDocument),
})
const scenesResponse = await fetch(`${baseUrl}/api/scenes`, { credentials: 'include' })
const statusResponse = await fetch(`${baseUrl}/api/scenes/${String(sceneId)}/status`, {
  method: 'POST',
  credentials: 'include',
  headers,
  body: JSON.stringify({ to: 'in_review' }),
})
```

Восстановление документа:

```ts
const response = await fetch(`${baseUrl}/api/annotations/reviewed-image.png`, {
  credentials: 'include',
})
```

Проверить остальные `e2e/*.spec.ts` поиском `pca.auth.token|Authorization`; все подготовительные API-запросы используют тот же cookie-подход, а не закомментированные/пропущенные тесты.

В `playwright.config.ts` в команду API добавить `PCA_AUTH_COOKIE_SECURE=false`; `PCA_CORS_ORIGINS=${baseURL}` сохранить. Это делает HTTP E2E независимым от браузерной обработки Secure на localhost.

- [ ] **Step 2: Написать failing auth-session e2e**

```ts
import { expect, test, type Page } from '@playwright/test'

const apiPort = process.env['E2E_API_PORT'] ?? '8091'
const apiBase = `http://localhost:${apiPort}`

async function loginThroughUi(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByLabel('Имя пользователя').fill('owner')
  await page.getByLabel('Пароль').fill('e2e-owner-password')
  await page.getByRole('button', { name: 'Войти' }).click()
  await expect(page.getByRole('button', { name: 'Выйти' })).toBeVisible()
}

test('cookie сохраняет вход после reload и очищается logout', async ({ page }) => {
  await loginThroughUi(page)
  expect(await page.evaluate(() => localStorage.getItem('pca.auth.token'))).toBeNull()
  expect(await page.evaluate(() => document.cookie)).not.toContain('park_session')

  await page.reload()
  await expect(page.getByRole('button', { name: 'Выйти' })).toBeVisible()
  await page.getByRole('button', { name: 'Выйти' }).click()
  await expect(page.getByRole('button', { name: 'Войти' })).toBeVisible()

  const status = await page.evaluate(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/scenes`, { credentials: 'include' })
    return response.status
  }, apiBase)
  expect(status).toBe(401)
})

test('legacy Bearer заменяется на cookie только после подтверждения', async ({ page, request }) => {
  const login = await request.post(`${apiBase}/api/auth/login`, {
    data: { username: 'owner', password: 'e2e-owner-password' },
  })
  expect(login.status()).toBe(200)
  const setCookie = login.headers()['set-cookie']
  expect(setCookie).toBeDefined()
  if (setCookie === undefined) {
    throw new Error('Нет Set-Cookie для legacy-миграции')
  }
  const match = /^park_session=([^;]+)/.exec(setCookie)
  if (match?.[1] === undefined) {
    throw new Error('Нет park_session для legacy-миграции')
  }
  const legacyToken = match[1]
  await page.goto('/')
  await page.evaluate((token) => {
    localStorage.setItem('pca.auth.token', token)
  }, legacyToken)
  await page.reload()

  await expect(page.getByRole('button', { name: 'Выйти' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('pca.auth.token'))).toBeNull()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Выйти' })).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('pca.auth.token'))).toBeNull()
})
```

Run: `E2E_PORT=5183 E2E_API_PORT=8093 corepack pnpm -F web exec playwright test e2e/auth-session.spec.ts`
Expected: FAIL до исправлений; после Tasks 3–4 новый login-тест может уже проходить, legacy-тест должен проверять двухшаговую миграцию.

- [ ] **Step 3: Прогнать весь e2e и зафиксировать задачу**

Run: `E2E_PORT=5183 E2E_API_PORT=8093 corepack pnpm test:e2e`
Expected: PASS во всех проектах Playwright; `image-viewer` больше не использует Bearer/localStorage.

```bash
git add packages/web/e2e packages/web/playwright.config.ts
git commit -m "#149 Cover cookie session migration in e2e"
```

---

### Task 6: ADR, эксплуатационная документация и follow-up

**Files:**
- Modify: `docs/adr.md`, `README.md`, `.env.example`, `compose.yaml`, `AGENTS.md`, `packages/api/AGENTS.md`, `packages/web/AGENTS.md`
- Modify: `docs/superpowers/specs/2026-11-23-httponly-cookie-sessions-design.md` — только если фактическая реализация расходится с Approved-спекой; сначала остановиться и согласовать расхождение с пользователем.

- [ ] **Step 1: Добавить ADR-030 и ссылку из ADR-020**

ADR-030 должен содержать Status=Accepted, Date фактической реализации и следующие решения:

```markdown
## ADR-030: Сессии в HttpOnly-cookie; Bearer только на переходный период

**Status:** Accepted
**Date:** 2026-11-25

### Decision

- Web получает `park_session` с HttpOnly, SameSite=Strict, Path=/ и Secure по
  умолчанию; login возвращает только user. Bearer принимается до отдельного
  follow-up не ранее 30 дней после cookie-релиза.
- Bearer → cookie идёт через GET /api/auth/me без продления expires_at; web
  подтверждает принятие cookie вторым cookie-only me и лишь затем удаляет
  pca.auth.token.
- Cookie mutations проверяют Origin по строгому PCA_CORS_ORIGINS после проверки
  сессии. Logout исключён, чтобы администратор не мог заблокировать выход;
  SameSite=Strict остаётся защитой от cross-site forced logout.
- PCA_AUTH_COOKIE_SECURE=false — явный HTTP-mode с warn. Все /api/auth/*
  возвращают Cache-Control: no-store; новых cookie crate-зависимостей нет.
- Cookie общая для разных портов одного hostname; параллельные инстансы должны
  использовать разные hostname или браузерные профили.
- HttpOnly предотвращает кражу токена, но не мешает XSS действовать от имени
  пользователя. OIDC позже выдаёт ту же серверную сессию через общий компонент.
```

В ADR-020 после раздела Decision добавить: транспорт Bearer/localStorage заменён ADR-030; серверные сессии, роли, авторство и OIDC-шов остаются в силе.

- [ ] **Step 2: Записать точную upgrade-инструкцию**

В README перед релизными заметками добавить:

```markdown
### Переход на HttpOnly-сессии (#149)

Перед обновлением добавьте полный origin UI в `PCA_CORS_ORIGINS`, например
`https://park.example`. Это обязательно и для same-origin `/api`. Для HTTP в
локальной сети явно задайте `PCA_AUTH_COOKIE_SECURE=false`; предпочтительный
режим — HTTPS со значением по умолчанию `true`.

Web и API обновляйте и откатывайте только вместе. Старые активные сессии будут
заменены на cookie при первом открытии нового web без продления срока. Bearer
является временным deprecated-механизмом и будет удалён отдельным изменением.
```

В `.env.example` добавить:

```dotenv
# Secure session cookie: true для HTTPS; false только для явно разрешённого HTTP LAN
# PCA_AUTH_COOKIE_SECURE=true
# Полные origins UI через запятую; обязательны и для same-origin production
# PCA_CORS_ORIGINS=http://localhost:5173
```

В `compose.yaml` environment API добавить:

```yaml
PCA_AUTH_COOKIE_SECURE: ${PCA_AUTH_COOKIE_SECURE:-true}
PCA_CORS_ORIGINS: ${PCA_CORS_ORIGINS:-http://localhost:5173,http://127.0.0.1:5173}
```

В env-таблицах и AGENTS обновить login `{user}`, cookie extractor, manual/global 401, no-store, `SecurityConfig`, Origin/CSRF и ограничение портов. Удалить описания `apiFetch` как автоматически читающего localStorage.

- [ ] **Step 3: Создать follow-up на окончательное удаление Bearer**

После мержа cookie-PR и публикации cookie-релиза создать issue с датой «не ранее» = дата релиза + 30 дней:

```bash
gh issue create \
  --title "Удалить переходный Bearer и legacy localStorage после cookie-релиза" \
  --body "Follow-up #149. Удалить Authorization из AuthUser/logout, legacy-auth-token.ts, CORS Authorization и переходные тесты. Не начинать ранее 30 дней после cookie-релиза: к этому моменту старые сессии истекли. Обновить ADR-030, README и AGENTS."
```

Сообщить пользователю ссылку на созданный issue; не создавать его заранее с неверной датой начала.

- [ ] **Step 4: Проверить документацию и зафиксировать задачу**

Run: `git diff --check && git diff origin/main -- README.md .env.example compose.yaml AGENTS.md packages/api/AGENTS.md packages/web/AGENTS.md docs/adr.md`
Expected: нет whitespace errors; каждый пункт Approved-спеки имеет документированное поведение.

```bash
git add README.md .env.example compose.yaml AGENTS.md packages/api/AGENTS.md packages/web/AGENTS.md docs/adr.md
git commit -m "#149 Document cookie session migration"
```

---

### Task 7: Полная проверка, review и PR

**Files:**
- Verify: все изменённые файлы Tasks 1–6.
- Create locally: `.tmp/149-pr-body.md` (не коммитить).

- [ ] **Step 1: Запустить обязательную самопроверку**

Run: `corepack pnpm agent:check`
Expected: PASS — format:check, lint, typecheck, web tests, cargo fmt/clippy/test без warnings. WASM должен быть предварительно собран согласно корневому AGENTS.md.

- [ ] **Step 2: Запустить e2e на выделенной паре портов**

Run: `E2E_PORT=5183 E2E_API_PORT=8093 corepack pnpm test:e2e`
Expected: PASS. Если порты заняты чужим процессом, не убивать его; выбрать другую пару и записать её в PR.

- [ ] **Step 3: Проверить границы diff**

Run: `git diff origin/main --check && git diff origin/main --stat && git status --short`
Expected: только auth/cookie/CSRF, связанные тесты, e2e и документация; `.tmp/` и `demo-screenshots/` не включены. Нет изменений схемы аннотаций, WASM-парсера или ослабленных тестов.

- [ ] **Step 4: Получить независимое review**

До PR/merge передать diff агенту `reviewer`, если пользователь явно разрешил сабагентов; иначе выполнить собственное review и попросить пользователя провести свежий взгляд. Critical/Important закрыть до merge. Отдельно сверить security-контракты по чек-листу `contract-checker` без запуска сабагента, если он не разрешён.

- [ ] **Step 5: Push и PR после явного разрешения на внешние действия**

Создать `.tmp/149-pr-body.md`:

```markdown
## Что сделано
- HttpOnly cookie sessions с плавной Bearer-миграцией.
- Origin/CSRF, strict config, no-store и контрольное cookie-only подтверждение.
- Обновлены integration/unit/e2e и эксплуатационная документация.

## Breaking change
Перед обновлением задать production origin в PCA_CORS_ORIGINS; для HTTP LAN
явно задать PCA_AUTH_COOKIE_SECURE=false. Web/API обновлять и откатывать парой.

## Проверки
- corepack pnpm agent:check
- E2E_PORT=5183 E2E_API_PORT=8093 corepack pnpm test:e2e

Closes #149
```

```bash
git push -u origin 149-httponly-cookie-sessions
gh pr create --base main --title "#149 HttpOnly-cookie сессии" --body-file .tmp/149-pr-body.md
```

Expected: PR создан, CI зелёный. Сообщить пользователю ссылку. Не мержить без отдельной явной команды; follow-up из Task 6 создаётся только после мержа и cookie-релиза.
