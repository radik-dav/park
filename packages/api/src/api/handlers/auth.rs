use axum::{
    Json,
    extract::State,
    extract::rejection::JsonRejection,
    http::HeaderMap,
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::api::auth_extractor::{AuthUser, RequireOwner, session_token};
use crate::api::security::ensure_allowed_origin;
use crate::api::session_cookie::{build_session_cookie, clear_session_cookie, set_cookie_header};
use crate::application::auth::{
    SESSION_TTL_DAYS, hash_password, issue_token, sha256_hex, verify_password,
};
use crate::domain::user::Role;
use crate::{AppState, api::errors::ApiError};

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    username: String,
    password: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateUserRequest {
    username: String,
    password: String,
    #[serde(default = "default_annotator_role")]
    role: String,
}

fn default_annotator_role() -> String {
    "annotator".to_string()
}

fn user_json(user: &crate::domain::user::User) -> Value {
    json!({ "id": user.id, "username": user.username, "role": user.role.as_str() })
}

/// Единственный открытый endpoint: обмен логин/пароль → сессионная cookie.
pub async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    payload: Result<Json<LoginRequest>, JsonRejection>,
) -> Result<Response, ApiError> {
    ensure_allowed_origin(&headers, false, &state.security)?;
    let Json(payload) = payload.map_err(ApiError::from)?;

    let found = state
        .auth
        .find_user_with_hash(&payload.username)
        .await
        .map_err(ApiError::from)?;

    let Some((user, password_hash)) = found else {
        return Err(ApiError::Unauthorized(
            "Неверное имя пользователя или пароль".to_string(),
        ));
    };
    // OIDC-пользователь без хеша локально не логинится (шов ADR-020).
    let Some(hash) = password_hash else {
        return Err(ApiError::Unauthorized(
            "Неверное имя пользователя или пароль".to_string(),
        ));
    };
    if !verify_password(&payload.password, &hash) {
        return Err(ApiError::Unauthorized(
            "Неверное имя пользователя или пароль".to_string(),
        ));
    }

    let token = issue_token();
    let expires_at = (chrono::Utc::now() + chrono::Duration::days(SESSION_TTL_DAYS))
        .format("%Y-%m-%d %H:%M:%S")
        .to_string();
    state
        .auth
        .insert_session(&sha256_hex(&token), user.id, &expires_at)
        .await
        .map_err(ApiError::from)?;

    let cookie = build_session_cookie(
        &token,
        SESSION_TTL_DAYS * 24 * 60 * 60,
        state.security.cookie_secure,
    )?;
    let mut response = Json(json!({ "user": user_json(&user) })).into_response();
    set_cookie_header(&mut response, cookie);
    Ok(response)
}

/// Logout без Origin-проверки (issue #149): администратор не должен мочь
/// заблокировать выход. Anonymous-запрос с чужим Origin не получает очищающую
/// cookie, чтобы SameSite=Strict не обходился через Set-Cookie. Всегда 200
/// при отсутствии/истёкшей сессии, сбой БД остаётся 5xx.
pub async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let session = session_token(&headers);
    // Cross-site top-level POST не несёт Strict-cookie, но принимает Set-Cookie
    // в ответе. Такой anonymous logout остаётся 200, но не разлогинивает локально.
    let suppress_cookie_clear = matches!(&session, Ok(None))
        && ensure_allowed_origin(&headers, false, &state.security).is_err();
    match session {
        Ok(Some(token)) => {
            state
                .auth
                .delete_session(&sha256_hex(&token))
                .await
                .map_err(ApiError::from)?;
        }
        Ok(None) => {}
        Err(error) => {
            // Некорректные auth-заголовки (например, дублирующаяся cookie): токен
            // не определить, серверную сессию не удалить — но выход блокировать
            // нельзя, cookie всё равно очищается.
            tracing::warn!(error = ?error, "logout: не удалось разобрать сессионные заголовки");
        }
    }
    let mut response = axum::response::Response::new(axum::body::Body::empty());
    if !suppress_cookie_clear {
        set_cookie_header(
            &mut response,
            clear_session_cookie(state.security.cookie_secure)?,
        );
    }
    Ok(response)
}

pub async fn me(auth: AuthUser) -> Json<Value> {
    Json(json!({ "user": user_json(&auth.user) }))
}

pub async fn list_users(
    RequireOwner(_): RequireOwner,
    State(state): State<AppState>,
) -> Result<Json<Value>, ApiError> {
    let users = state.auth.list_users().await.map_err(ApiError::from)?;
    Ok(Json(
        json!({ "users": users.iter().map(user_json).collect::<Vec<_>>() }),
    ))
}

pub async fn create_user(
    RequireOwner(_): RequireOwner,
    State(state): State<AppState>,
    payload: Result<Json<CreateUserRequest>, JsonRejection>,
) -> Result<Json<Value>, ApiError> {
    let Json(payload) = payload.map_err(ApiError::from)?;

    let username = payload.username.trim();
    if username.is_empty() || payload.password.is_empty() {
        return Err(ApiError::BadRequest(
            "Имя пользователя и пароль обязательны".to_string(),
        ));
    }
    let role = Role::parse(&payload.role)
        .ok_or_else(|| ApiError::BadRequest("Роль должна быть owner или annotator".to_string()))?;

    let hash = hash_password(&payload.password).map_err(ApiError::from)?;
    let user = state
        .auth
        .create_user(username, Some(&hash), role)
        .await
        .map_err(ApiError::from)?;

    Ok(Json(json!({ "user": user_json(&user) })))
}
