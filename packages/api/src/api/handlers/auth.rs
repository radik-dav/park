use axum::{
    Json,
    extract::State,
    extract::rejection::JsonRejection,
    http::{HeaderMap, header::AUTHORIZATION},
};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::api::auth_extractor::{AuthUser, RequireOwner};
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

/// Единственный открытый endpoint: обмен логин/пароль → сессионный токен.
pub async fn login(
    State(state): State<AppState>,
    payload: Result<Json<LoginRequest>, JsonRejection>,
) -> Result<Json<Value>, ApiError> {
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

    Ok(Json(json!({ "token": token, "user": user_json(&user) })))
}

pub async fn logout(State(state): State<AppState>, headers: HeaderMap) -> Result<(), ApiError> {
    if let Some(token) = headers
        .get(AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
    {
        state
            .auth
            .delete_session(&sha256_hex(token))
            .await
            .map_err(ApiError::from)?;
    }
    Ok(())
}

pub async fn me(auth: AuthUser) -> Json<Value> {
    Json(json!({ "user": user_json(&auth.0) }))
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
